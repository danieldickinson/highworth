<?php
declare(strict_types=1);
// Trusted release templates, structured editorial content, read-only database role.
function esc(string $s): string {
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}
function safeLink(string $s): bool {
    return !preg_match('/[\x00-\x20\\\\]/', $s) && $s !== '' && !str_starts_with($s, '//')
        && (preg_match('~^(?:https?://|tel:|mailto:)~i', $s) || !preg_match('~^[^/?#]*:~', $s));
}
function fields(array $v): array {
    $tokens = [];
    foreach (['name','address','telephone','email','website'] as $key) {
        $tokens['{{'.$key.'}}'] = $v[$key] ?? '';
    }
    $tokens['{{telephone_href}}'] = empty($v['telephone']) ? '' : 'tel:'.preg_replace('/[^0-9+]/','',$v['telephone']);
    $tokens['{{email_href}}'] = empty($v['email']) ? '' : 'mailto:'.$v['email'];
    $tokens['{{website_host}}'] = preg_replace('/^www\./','',parse_url($v['website'] ?? '', PHP_URL_HOST) ?: '');
    return $tokens;
}
function rich(mixed $node, array $tokens): string {
    if (is_string($node)) return esc(strtr($node,$tokens));
    if (!$node) return '';
    if (array_is_list($node)) return implode('',array_map(fn($n) => rich($n,$tokens), $node));
    $tag = $node['tag'];
    if (!in_array($tag,['a','p','span','strong','em','ul','li','br'],true)) {
        throw new RuntimeException('Unknown listing element');
    }
    $body = rich($node['children'],$tokens);
    $attrs = '';
    foreach ($node['attrs'] as $k=>$raw) {
        $val = strtr($raw,$tokens);
        if ($k === 'href' && $tag === 'a' && !safeLink($val)) return $body;
        if ($k === 'class' || ($k === 'href' && $tag === 'a')) $attrs .= ' '.$k.'="'.esc($val).'"';
    }
    return $tag==='br' ? '<br>' : '<'.$tag.$attrs.'>'.$body.'</'.$tag.'>';
}
function dogBadge(array $policy, string $name): string {
    $colour = in_array($policy['colour'],['amber','green','red'],true) ? $policy['colour'] : 'amber';
    $class = 'dog-access dog-access--'.$colour;
    $label = esc($policy['label']);
    if (empty($policy['detail'])) return '<span class="'.$class.' dog-access-badge">'.$label.'</span>';
    return '<details class="'.$class.'"><summary aria-label="'.$label.' — details for '.esc($name).'">'.$label.
           '</summary><div class="dog-access-detail">'.esc($policy['detail']).'</div></details>';
}
function contact(array $v,array $tokens,?array $action): string {
    $existing=json_encode([$v['contact'],$action],JSON_THROW_ON_ERROR);
    $items=[rich($v['contact'],$tokens)];
    foreach (['address','telephone','email','website'] as $key) {
        if (empty($v[$key]) || str_contains($existing,'{{'.$key.'}}') || str_contains($existing,'{{'.$key.'_href}}')) continue;
        $url = $tokens['{{'.$key.'_href}}'] ?? ($key==='website' ? $v['website'] : '');
        $label = $key==='website' ? 'Website' : $v[$key];
        $items[] = safeLink($url) ? '<a href="'.esc($url).'">'.esc($label).'</a>' : esc($label);
    }
    $line=implode(' <span class="sep">·</span> ',array_filter($items));
    return $line ? '<p class="venue-meta">'.$line.'</p>' : '';
}
function card(array $p): string {
    $v=$p['venue']; $tokens=fields($v);
    $header='<h3>'.esc($v['name']).'</h3>';
    if ($p['filtered']) $header='<div class="listing-heading">'.$header.dogBadge($v['dog'],$v['name']).'</div>';
    $pills=implode(' ',array_map(fn($pill)=>rich($pill,$tokens),$p['pills']));
    $attrs=' data-venue-id="'.esc($v['id']).'"';
    $description=rich($p['description'] ?? $v['description'],$tokens);
    if (!empty($p['photo'])) $description=photoFigure($p['photo']).$description;
    $meta=contact($v,$tokens,$p['link']);
    if (!$p['filtered'] && !empty($p['schedule'])) {
        $description.='<details class="opening-details"><summary>Published opening hours</summary><p>'.
            esc($p['schedule']['summary']).'</p></details>';
    }
    if ($p['layout']==='card') {
        return '<div class="card-body"'.$attrs.'>'.$header.($pills ? '<p>'.$pills.'</p>' : '').$meta.$description.rich($p['link'],$tokens).'</div>';
    }
    if ($p['filtered']) $attrs.=' data-listing-id="'.esc($p['slot']).'" data-dog-friendly="'.($v['dog']['friendly']?'true':'false').'"';
    if ($p['anchor']) $attrs.=' id="'.esc($p['anchor']).'"';
    return '<div class="venue"'.$attrs.'><div class="venue-head">'.$header.' '.$pills.'</div>'.$meta.$description.'</div>';
}
function credits(array $rows): string {
    $seen=[]; $html='';
    foreach ($rows as $p) {
        $v=$p['venue'];
        if (isset($seen[$v['id']])) continue;
        $seen[$v['id']]=true;
        $notes=[]; $covered=[];
        if (!$p['filtered'] && !empty($p['schedule'])) {
            $s=$p['schedule'];
            $p['evidence'][]=['kind'=>'opening hours','scope'=>'Published opening hours',
                'checked_on'=>$s['checked_on'],'source_date_note'=>$s['source_date_note'],'source_urls'=>$s['source_urls']];
        }
        foreach ($p['evidence'] as $e) {
            if (in_array($e['kind'],['editorial review','directory review','dog access'],true)) {
                foreach ($e['source_urls'] as $url) $covered[$url]=true;
            }
        }
        foreach ($p['evidence'] as $e) {
            $urls=$e['source_urls'];
            if ($e['kind']==='published credit') continue;
            if ($e['kind']==='listing link' && !$e['checked_on']) {
                if ($urls && !array_diff($urls,array_keys($covered))) continue;
            }
            if ($e['kind']==='dog access' && !$urls && $e['status']==='unknown') continue;
            $text=esc($e['scope']);
            if ($e['kind']!=='published credit' && $e['checked_on']) $text.=' · Checked '.esc($e['checked_on']);
            if ($e['source_date_note']) $text.='. '.esc($e['source_date_note']);
            foreach ($urls as $url) {
                if (preg_match('~^https?://~i',$url) && safeLink($url)) $text.=' <a href="'.esc($url).'">'.esc(parse_url($url,PHP_URL_HOST) ?: $url).'</a>';
            }
            $notes[$text]=true;
        }
        if ($notes) $html.='<li><strong>'.esc($v['name']).'</strong> '.implode('<br>',array_keys($notes)).'</li>';
    }
    return $html;
}
function structured(array $node,array $names,array $added): array {
    if (isset($node['name'],$names[$node['name']]) && in_array($node['@type'] ?? '', ['GovernmentOffice'],true)) {
        return $names[$node['name']]['venue']['published'] ? entity($node,$names[$node['name']]) : [];
    }
    if (($node['@type'] ?? '')==='ItemList') {
        $items=[];
        foreach ($node['itemListElement'] as $entry) {
            $name=$entry['item']['name'];
            if (isset($names[$name])) {
                if (!$names[$name]['venue']['published']) continue;
                $entry['item']=entity($entry['item'],$names[$name]);
            }
            $entry['position']=count($items)+1;
            $items[]=$entry;
        }
        foreach ($added as $p) {
            $item=entity(['@type'=>'Place','url'=>''],$p);
            $items[]=['@type'=>'ListItem','position'=>count($items)+1,'item'=>$item];
        }
        $node['itemListElement']=$items;
        $node['numberOfItems']=count($items);
    }
    return $node;
}
function entity(array $node,array $p): array {
    $v=$p['venue']; $node['name']=$v['name'];
    $node['@id']='https://discoverhighworth.com/#venue-'.$v['id'];
    foreach (['address'=>'address','telephone'=>'telephone','email'=>'email','url'=>'website'] as $key=>$field) {
        // A map, event organiser, neighbouring shop or directory is a useful link
        // without being the business's own website.
        if ($key==='url' && (!isset($node[$key]) || in_array($v['id'],['highworth-hardware','tasty-garden'],true))) {
            unset($node[$key]);
            continue;
        }
        if (!empty($v[$field])) $node[$key]=$v[$field];
        else unset($node[$key]);
    }
    if ($v['hours_edited']) unset($node['openingHours'],$node['openingHoursSpecification']);
    if ($p['schema_description']) $node['description']=html_entity_decode(strip_tags(rich($p['description'] ?? $v['description'],fields($v))),ENT_QUOTES|ENT_HTML5,'UTF-8');
    return $node;
}
function renderPage(string $html,array $rows): string {
    $slots=[]; $names=[]; $added=[]; $following=[]; $visible=[];
    foreach ($rows as $p) {
        if ($p['schema_name']) $names[$p['schema_name']]=$p;
        if ($p['venue']['published']) $visible[]=$p;
        if ($p['after_slot']!==null) {
            if ($p['venue']['published']) {
                $following[$p['after_slot']][]=$p;
                $added[]=$p;
            }
        } else {
            $slots[$p['slot']]=$p;
        }
    }
    // Include the outer card and any illustration when a card is archived.
    $pattern='~(?:(<div class="card"[^>]*>\s*(?:<div class="card-media">[^\n]*\n\s*)?))?'.
             '<!--dh-listing ([a-z0-9-]+)-->.*?<!--/dh-listing-->(?(1)\s*</div>)~s';
    $html=preg_replace_callback($pattern,function($m) use(&$slots,$following) {
        $key=$m[2];
        if (!isset($slots[$key])) throw new RuntimeException('Unknown listing '.$key);
        $base=$slots[$key];
        unset($slots[$key]);
        $out='';
        foreach ([$base,...($following[$key]??[])] as $p) {
            if (!$p['venue']['published']) continue;
            if ($p['layout']==='venue') {
                $out.=card($p);
                continue;
            }
            if (!$m[1]) throw new RuntimeException('Missing card wrapper');
            $wrapper=$p['after_slot']===null ? $m[1] : '<div class="card">';
            if ($p['filtered']) {
                $attrs=' data-listing-id="'.esc($p['slot']).'" data-dog-friendly="'.($p['venue']['dog']['friendly']?'true':'false').'"';
                $wrapper=preg_replace('~^<div class="card"[^>]*>~','<div class="card"'.$attrs.'>',$wrapper);
            }
            $out.=$wrapper.card($p).'</div>';
        }
        return $out;
    },$html,-1,$count);
    if ($slots || !$count) throw new RuntimeException('Directory template and database differ');
    $inserted=false;
    $html=preg_replace_callback('~<!--dh-credits-->.*?<!--/dh-credits-->~s',function() use(&$inserted,$visible) {
        if ($inserted) return '';
        $inserted=true;
        return credits($visible);
    },$html);
    if (!$inserted) throw new RuntimeException('Missing listing credits');
    $html=preg_replace('~<h3>Additional listing checks</h3>\s*<ul class="listing-source-notes">\s*</ul>~','',$html);
    return preg_replace_callback('~(<script type="application/ld\+json">)(.*?)(</script>)~s',function($m) use($names,$added) {
        $json=json_decode($m[2],true,512,JSON_THROW_ON_ERROR);
        $json['@graph']=array_values(array_filter(array_map(fn($n)=>structured($n,$names,$added),$json['@graph'])));
        return $m[1].json_encode($json,JSON_THROW_ON_ERROR|JSON_HEX_TAG|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES).$m[3];
    },$html);
}
function loadRows(PDO $db,string $page): array {
    $q=$db->prepare("SELECT (to_jsonb(p) || jsonb_build_object('venue',to_jsonb(v),
        'photo',(SELECT to_jsonb(m) FROM public_photo m WHERE m.id=v.photo_id),
        'schedule',(SELECT to_jsonb(s) FROM opening_schedule s WHERE s.venue_id=v.id ORDER BY (s.listing_id=p.slot) DESC, s.listing_id LIMIT 1),
        'evidence',
        COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM venue_evidence e WHERE e.venue_id=v.id),'[]'::jsonb)))::text
        FROM venue_placement p JOIN venue v ON v.id=p.venue_id WHERE p.page=? ORDER BY v.name,p.slot");
    $q->execute([$page]);
    return array_map(fn($r)=>json_decode($r,true,512,JSON_THROW_ON_ERROR),$q->fetchAll(PDO::FETCH_COLUMN));
}
require_once __DIR__.'/pages.php';
if (PHP_SAPI !== 'cli') {
    $page=ltrim($_SERVER['DOCUMENT_URI'],'/');
    if (str_ends_with($page,'/')) $page.='index.html';
    if (!preg_match('~^(?:index|(?:visit|do|residents|town|council)/[a-z-]+)\.html$~D',$page)) {
        http_response_code(404); exit;
    }
    $file=dirname(__DIR__,2).'/releases/'.basename(__DIR__).'/'.$page;
    if (!is_file($file)) { http_response_code(404); exit; }
    $template=file_get_contents($file);
    try {
        $db=new PDO('pgsql:host=/var/run/postgresql;dbname=discover_highworth;connect_timeout=2','highworth_web',null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
        $db->exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        $response=contentPage($db,$template,$page);
        $db->exec('COMMIT');
        header('X-Discover-Highworth-Content: postgresql');
        if (str_contains($template,'<!--dh-listing ')) header('X-Discover-Highworth-Listings: postgresql');
        if (isset(MAP_PATHS[$page])) header('X-Discover-Highworth-Maps: postgresql');
        echo $response;
    } catch (Throwable $err) {
        error_log('Directory fallback for '.$page.': '.$err->getMessage());
        header('X-Discover-Highworth-Content: snapshot');
        header('X-Discover-Highworth-Listings: snapshot');
        header('Cache-Control: no-store');
        echo $template;
    }
}
