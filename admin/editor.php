<?php
declare(strict_types=1);
// Invoked on the server over authenticated SSH. No HTTP route or password.
if (PHP_SAPI !== 'cli') exit;
date_default_timezone_set('Europe/London');
require_once __DIR__.'/pages.php';
require_once __DIR__.'/maps.php';
require_once __DIR__.'/media.php';
require_once __DIR__.'/../database/listings.php';
function requireInput(bool $ok, string $message): void {
    if (!$ok) throw new InvalidArgumentException($message);
}
function encode(mixed $value): string {
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}
function query(string $sql, array $args=[]): PDOStatement {
    global $db;
    $stmt=$db->prepare($sql);
    $stmt->execute($args);
    return $stmt;
}
function rows(string $sql, array $args=[]): array {
    return array_map(fn($row)=>json_decode($row,true,512,JSON_THROW_ON_ERROR),query($sql,$args)->fetchAll(PDO::FETCH_COLUMN));
}
function readRecord(string $id): array {
    $result=rows("SELECT jsonb_build_object('venue',to_jsonb(v),
        'placements',(SELECT jsonb_agg(p ORDER BY page,slot) FROM venue_placement p WHERE venue_id=v.id),
        'evidence',coalesce((SELECT jsonb_agg(e ORDER BY id) FROM venue_evidence e WHERE venue_id=v.id),'[]'),
        'hours',coalesce((SELECT jsonb_agg(s ORDER BY listing_id) FROM opening_schedule s WHERE venue_id=v.id),'[]'))
        FROM venue v WHERE id=?",[$id]);
    requireInput(count($result)===1,'This listing could not be found.');
    $data=$result[0];
    $data['version']=hash('sha256',encode($data));
    return $data;
}
function catalogue(): array {
    return rows("SELECT json_build_object('id',id,'name',name,'address',address,'published',published,
        'pages',(SELECT array_agg(page ORDER BY page) FROM venue_placement WHERE venue_id=v.id),
        'checked',(SELECT max(checked_on) FROM venue_evidence WHERE venue_id=v.id AND kind NOT IN ('dog access','published credit')),
        'due',(SELECT min(review_due) FROM opening_schedule WHERE venue_id=v.id))
        FROM venue v ORDER BY lower(name),id");
}
function validDate(?string $d): string {
    requireInput(is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/D',$d) &&
        checkdate((int)substr($d,5,2),(int)substr($d,8,2),(int)substr($d,0,4)), 'Enter a valid calendar date.');
    return $d;
}
function checkedDate(string $date): string {
    requireInput(validDate($date)<=date('Y-m-d'),'A verification date cannot be in the future.');
    return $date;
}
function validUrl(string $url): void {
    requireInput((bool)filter_var($url,FILTER_VALIDATE_URL) && preg_match('~^https?://~i',$url),
        'Use a complete website address starting with https:// or http://. Check '.$url);
}
function checkLinks(array $urls): void {
    foreach ($urls as $url) validUrl($url);
}
function validateRich(array $nodes, int $depth=0): void {
    requireInput(array_is_list($nodes) && $depth<10,'Invalid formatted text.');
    foreach ($nodes as $node) {
        if (is_string($node)) continue;
        requireInput(in_array($node['tag'],['a','p','span','strong','em','ul','li','br'],true),'Unsupported text format.');
        foreach ($node['attrs'] as $key=>$value) {
            requireInput(is_string($value) && in_array($key,['class','href'],true),'Invalid link or formatting.');
            if ($key==='href' && !preg_match('~^(?:\{\{(?:website|telephone_href|email_href)\}\}$|mailto:|tel:|\.\./|#|/(?!/))~',$value)) validUrl($value);
        }
        validateRich($node['children'],$depth+1);
    }
}
function saveEvidence(string $id,array $list,array $original,array $pages): void {
    $existing=array_column($original,null,'id');
    foreach ($list as $item) {
        $key=$item['id']??null;
        $before=$key ? ($existing[$key]??null) : null;
        requireInput(!$key || $before!==null,'Unknown source record.');
        unset($existing[$key]);
        if ($before && $before==$item) continue;
        requireInput(in_array($item['origin_page'],$pages,true),'Select a page for each source.');
        requireInput(trim($item['scope'])!=='','Describe what each source covers.');
        checkLinks($item['source_urls']);
        if ($item['checked_on']) checkedDate($item['checked_on']);
        $args=[$item['origin_page'],$item['scope'],encode($item['source_urls']),$item['checked_on']?:null,
               $item['status']?:null,$item['source_date_note']?:null,$id];
        if ($key) {
            query("UPDATE venue_evidence SET origin_page=?,scope=?,source_urls=ARRAY(SELECT jsonb_array_elements_text(?::jsonb)),
                checked_on=?,status=?,source_date_note=? WHERE venue_id=? AND id=?", [...$args,$key]);
        } else {
            query("INSERT INTO venue_evidence(origin_page,scope,source_urls,checked_on,status,source_date_note,venue_id,kind)
                VALUES(?,?,ARRAY(SELECT jsonb_array_elements_text(?::jsonb)),?,?,?,?, 'editorial review')",$args);
        }
    }
    foreach ($existing as $key=>$old) query('DELETE FROM venue_evidence WHERE venue_id=? AND id=?',[$id,$key]);
}
function saveHours(string $id,string $name,array $hours,array $original,array $slots): void {
    $old=array_column($original,null,'listing_id');
    $seen=[];
    foreach ($hours as $row) {
        $key=$row['listing_id'];
        requireInput(in_array($key,$slots,true) && !isset($seen[$key]),'Choose a different listing for each schedule.');
        $seen[$key]=true;
        if (isset($old[$key]) && $row==$old[$key]) continue;
        requireInput(trim($row['summary'])!=='' && count($row['source_urls'])>0,'Opening hours need a summary and a source URL.');
        checkLinks($row['source_urls']);
        requireInput(checkedDate($row['checked_on'])<=validDate($row['review_due']),'The review date must be on or after verification.');
        foreach ($row['weekly_open_days'] as $day) requireInput(is_int($day) && $day>=0 && $day<=6,'Invalid opening day.');
        foreach ($row['exceptions'] as $date=>$state) {
            validDate($date);
            requireInput($state===null || is_bool($state),'Choose an exception status.');
        }
        $ranges=[];
        foreach ($row['exceptions_ranges'] as $range) {
            requireInput(validDate($range['from'])<=validDate($range['to']) && (is_bool($range['open']) || $range['open']===null),'Check the exception date range.');
            foreach ($ranges as $r) requireInput($range['to']<$r['from'] || $range['from']>$r['to'],'Date ranges cannot overlap. A single day can override a range.');
            $ranges[]=$range;
        }
        $result=query("INSERT INTO opening_schedule(listing_id,venue_id,name,weekly_open_days,summary,source_urls,checked_on,review_due,source_date_note,exceptions,exceptions_ranges)
            VALUES(?,?,?,ARRAY(SELECT jsonb_array_elements_text(?::jsonb)::smallint),?,ARRAY(SELECT jsonb_array_elements_text(?::jsonb)),?,?,?,?,?)
            ON CONFLICT(listing_id) DO UPDATE SET name=excluded.name,weekly_open_days=excluded.weekly_open_days,summary=excluded.summary,
            source_urls=excluded.source_urls,checked_on=excluded.checked_on,review_due=excluded.review_due,source_date_note=excluded.source_date_note,
            exceptions=excluded.exceptions,exceptions_ranges=excluded.exceptions_ranges WHERE opening_schedule.venue_id=excluded.venue_id",
            [$key,$id,$name,encode($row['weekly_open_days']),$row['summary'],encode($row['source_urls']),$row['checked_on'],$row['review_due'],
             $row['source_date_note']??'',encode((object)$row['exceptions']),encode($ranges)]);
        requireInput($result->rowCount()===1,'This schedule belongs to another venue.');
    }
    foreach (array_diff_key($old,$seen) as $key=>$unused) query('DELETE FROM opening_schedule WHERE venue_id=? AND listing_id=?',[$id,$key]);
}
function save(array $data): array {
    $v=$data['venue'] + ['address'=>null,'email'=>null,'telephone'=>null,'website'=>null];
    $id=$v['id'];
    $new=empty($data['version']);
    requireInput((bool)preg_match('/^[a-z0-9-]{1,160}$/D',$id),'Enter a listing name with letters or numbers.');
    query('SELECT pg_advisory_xact_lock(hashtext(?))',[$id]);
    if ($new) {
        requireInput(!query('SELECT 1 FROM venue WHERE id=? OR lower(name)=lower(?)',[$id,trim($v['name'])])->fetchColumn(),
            'That listing already exists. Open its shared record to edit it.');
        $old=['evidence'=>[],'hours'=>[],'placements'=>[]];
    } else {
        $old=readRecord($id);
        requireInput(hash_equals($old['version'],$data['version']),'Another edit was saved. Reload this listing before saving again.');
    }
    requireInput(trim($v['name'])!=='' && is_bool($v['published']),'A listing name is required.');
    if ($v['website']) validUrl($v['website']);
    if ($v['email']) requireInput((bool)filter_var($v['email'],FILTER_VALIDATE_EMAIL),'Check the email address.');
    validateRich($v['description']);
    validateRich($v['contact']);
    $dog=$v['dog'];
    if ($dog) requireInput(is_bool($dog['friendly']) && in_array($dog['colour'],['red','amber','green'],true)
        && trim($dog['label'])!=='' && ($dog['colour']==='amber' || $dog['friendly']===($dog['colour']==='green')),'Check the dog policy and label.');
    $args=[trim($v['name']),$v['address']?:null,$v['telephone']?:null,$v['email']?:null,$v['website']?:null,
           encode($v['contact']),encode($v['description']),$dog?encode($dog):null,$v['published']?'true':'false',$id];
    if ($new) query('INSERT INTO venue(name,address,telephone,email,website,contact,description,dog,published,id) VALUES(?,?,?,?,?,?,?,?,?,?)',$args);
    else query('UPDATE venue SET name=?,address=?,telephone=?,email=?,website=?,contact=?,description=?,dog=?,published=? WHERE id=?',$args);
    $photo=$v['photo_id']??null;
    if ($photo!==null) activePhoto($photo);
    query('UPDATE venue SET photo_id=? WHERE id=?',[$photo,$id]);
    query('INSERT INTO listing_revision(venue_id,previous_record) VALUES(?,?)',[$id,$new?null:encode($old)]);
    $pages=[]; $slots=[];
    $prior=array_column($old['placements'],null,'page');
    foreach ($data['placements'] as $p) {
        $page=$p['page'];
        requireInput(!in_array($page,$pages,true),'Choose each page once.');
        $description=$p['description'];
        if ($description!==null) validateRich($description);
        $desc=$description===null?null:encode($description);
        if (isset($prior[$page])) {
            $base=$prior[$page];
            $slot=$base['slot'];
            query('UPDATE venue_placement SET description=? WHERE page=? AND slot=? AND venue_id=?',[$desc,$page,$slot,$id]);
            unset($prior[$page]);
        } else {
            $slot=$id;
            $base=rows('SELECT to_jsonb(p) FROM venue_placement p WHERE page=? AND slot=? AND after_slot IS NULL',[$page,$p['after_slot']])[0]??null;
            requireInput($base!==null,'Choose where the listing should appear.');
            query("INSERT INTO venue_placement(page,slot,venue_id,layout,filtered,pills,description,schema_description,after_slot)
                VALUES(?,?,?,?,?,'[]',?,true,?)",[$page,$slot,$id,$base['layout'],$base['filtered']?'true':'false',$desc,$base['slot']]);
        }
        requireInput(!$base['filtered'] || $dog,'Select a dog policy for Visit listings.');
        $pages[]=$page;
        $slots[]=$slot;
    }
    requireInput($pages && !$prior,'Each existing page must be retained.');
    saveEvidence($id,$data['evidence'],$old['evidence'],$pages);
    saveHours($id,$v['name'],$data['hours'],$old['hours'],$slots);
    if ($data['hours']!=$old['hours']) query('UPDATE venue SET hours_edited=true WHERE id=?',[$id]);
    if (!$new && $old['venue']['name']!==$v['name']) {
        query('UPDATE opening_schedule SET name=? WHERE venue_id=?',[$v['name'],$id]);
    }
    return readRecord($id);
}
try {
    $input=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
    $database=($argv[1]??'')==='--trial'?'dh_editor_trial':'discover_highworth';
    $db=new PDO('pgsql:host=/var/run/postgresql;dbname='.$database.';connect_timeout=3',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $db->beginTransaction();
    $db->exec("SET LOCAL statement_timeout='8s'");
    $result=match ($input['action']) {
        'list'=>['items'=>catalogue(),'targets'=>rows("SELECT json_build_object('page',page,'slot',slot,'name',name,'filtered',filtered)
                FROM venue_placement p JOIN venue v ON v.id=p.venue_id WHERE after_slot IS NULL ORDER BY page,name")],
        'media'=>mediaCatalogue(),
        'saveMedia'=>saveMedia($input['photo']),
        'mediaPreview'=>mediaPreview($input['ids'],($input['detail']??false)===true),
        'maps'=>mapCatalogue(),
        'saveLocation'=>saveLocation($input['location']),
        'pages'=>rows("SELECT json_build_object('path',path,'name',name,'version',version,'updated_at',updated_at)
            FROM content_page ORDER BY (path='@shared') DESC,(path='index.html') DESC,path"),
        'page'=>publicPageData(getPage($input['path'],true)),
        'publishPage'=>updatePage($input['page'],false),
        'previewPage'=>updatePage($input['page'],true),
        'get'=>readRecord($input['id']),
        'save'=>save($input['record']),
        default=>throw new InvalidArgumentException('Unknown editor action.')
    };
    $out=encode($result);
    $db->commit();
    echo $out;
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    if (!$e instanceof InvalidArgumentException) error_log($e->getMessage());
    echo encode(['error'=>$e instanceof InvalidArgumentException ? $e->getMessage() : 'The database could not complete this request. Check the fields and try again.']);
}
