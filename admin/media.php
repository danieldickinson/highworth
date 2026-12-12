<?php
declare(strict_types=1);

function mediaCatalogue(): array {
    return rows("SELECT to_jsonb(a) || jsonb_build_object('uses',coalesce((
        SELECT jsonb_agg(jsonb_build_object('page',u.page,'label',u.label,'visible',u.visible)
            ORDER BY u.page,u.label) FROM media_usage u WHERE u.asset_id=a.id),'[]'))
        FROM media_asset a ORDER BY a.id DESC");
}
function mediaPreview(array $ids,bool $detail): array {
    requireInput(array_is_list($ids) && count($ids)<=($detail?1:12),'Select fewer photos.');
    foreach ($ids as $id) requireInput(is_int($id) && $id>0,'Invalid image ID.');
    $column=$detail?'small':'thumb';
    return rows("SELECT json_build_object('id',asset_id,'image',encode($column,'base64'))
                 FROM media_image WHERE asset_id=ANY(?::bigint[])",['{'.implode(',',$ids).'}']);
}
function photoText(mixed $text,int $limit=600): string {
    $text=trim(pageText($text));
    requireInput(mb_strlen($text)<=$limit,"Use no more than $limit characters per photo field.");
    return $text;
}
function convertPhoto(string $base64): array {
    $bytes=base64_decode($base64,true);
    requireInput($bytes!==false && strlen($bytes)>0 && strlen($bytes)<=20971520,'Choose a photograph up to 20 MB.');
    $proc=proc_open(['/srv/discover-highworth/photo-venv/bin/python','-I',__DIR__.'/convert_photo.py'],
        [['pipe','r'],['pipe','w'],['file','/dev/null','w']],$pipes);
    if (!$proc) throw new RuntimeException('Photo converter unavailable');
    $written=@fwrite($pipes[0],$bytes);
    fclose($pipes[0]);
    $json=stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    requireInput(proc_close($proc)===0 && $written===strlen($bytes),
        'Could not read this photo. Choose a still JPEG, PNG, WebP or HEIC up to 52 megapixels.');
    return json_decode($json,true,512,JSON_THROW_ON_ERROR);
}
function saveMedia(array $data): array {
    $title=photoText($data['title'],180);
    $alt=photoText($data['alt']);
    $caption=photoText($data['caption'],2000);
    $credit=photoText($data['credit']);
    $source=photoText($data['source'],2048);
    if ($source!=='') validUrl($source);
    requireInput($title!=='' && $alt!=='' && $credit!=='','Enter a title, image description and credit.');
    if (!isset($data['id'])) {
        requireInput(($data['permission']??false)===true,'Confirm permission to publish the photograph.');
        $image=convertPhoto($data['file']??'');
        $hash=hash('sha256',base64_decode($image['large'],true));
        query('SELECT pg_advisory_xact_lock(hashtext(?))',[$hash]);
        $existing=query('SELECT title FROM media_asset WHERE fingerprint=?',[$hash])->fetchColumn();
        requireInput($existing===false,'This photo is already in the library as “'.$existing.'”. Check archived photos too.');
        $id=query('INSERT INTO media_asset(title,alt,caption,credit,source,fingerprint,width,height) VALUES(?,?,?,?,?,?,?,?) RETURNING id',
            [$title,$alt,$caption,$credit,$source,$hash,$image['width'],$image['height']])->fetchColumn();
        query("INSERT INTO media_image(asset_id,thumb,small,large)
               VALUES(?,decode(?,'base64'),decode(?,'base64'),decode(?,'base64'))",
            [$id,$image['thumb'],$image['small'],$image['large']]);
    } else {
        $id=$data['id'];
        $old=rows('SELECT to_jsonb(m) FROM media_asset m WHERE id=? FOR UPDATE',[$id])[0]??null;
        requireInput($old && $old['version']===$data['version'],'This photo has changed. Refresh the library before saving.');
        requireInput(is_bool($data['archived']),'Choose a valid photo status.');
        if ($old['external_url']) requireInput($source!=='','Keep a source link for Wikimedia photographs.');
        if ($data['archived']) {
            requireInput(!query('SELECT 1 FROM media_usage WHERE asset_id=?',[$id])->fetchColumn(),
                'Remove this photo from its pages and listings before archiving it.');
        }
        query('INSERT INTO media_revision(asset_id,version,previous_record) VALUES(?,?,?)',[$id,$old['version'],encode($old)]);
        query('UPDATE media_asset SET title=?,alt=?,caption=?,credit=?,source=?,archived=?,version=version+1,updated_at=now() WHERE id=?',
            [$title,$alt,$caption,$credit,$source,$data['archived']?'true':'false',$id]);
    }
    return ['id'=>(int)$id,'items'=>mediaCatalogue()];
}
function activePhoto(mixed $id): int {
    requireInput(is_int($id) && $id>0 && (bool)query(
        'SELECT 1 FROM media_asset WHERE id=? AND NOT archived FOR SHARE',[$id])->fetchColumn(),
        'Choose an active photograph from the library.');
    return $id;
}
function photoPlacements(array $block,mixed $input): array {
    requireInput(is_array($input) && array_is_list($input) && count($input)<=24,'Choose up to 24 photographs in a section.');
    $photos=[];
    $slots=count(photoSlots($block['pattern']));
    foreach ($input as $p) {
        $slot=$p['slot'];
        requireInput(in_array($block['kind'],['section','intro','custom'],true) &&
            is_int($slot) && $slot>=0 && $slot<$slots+24 && !isset($photos[$slot]),'Invalid photo position.');
        $photos[$slot]=['slot'=>$slot,'asset_id'=>activePhoto($p['asset_id']),
            'alt'=>photoText($p['alt']),'caption'=>photoText($p['caption'],2000)];
    }
    return array_values($photos);
}
