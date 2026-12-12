<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli' || !in_array($argv[1]??'',['--trial','--live'],true)) exit(1);
require_once __DIR__.'/media.php';
$db=new PDO('pgsql:host=/var/run/postgresql;dbname='.($argv[1]==='--trial'?'dh_editor_trial':'discover_highworth'));
$db->beginTransaction();
$db->exec(file_get_contents(__DIR__.'/media.sql'));
$insert=$db->prepare('INSERT INTO media_asset (title,alt,caption,credit,source,external_url,width,height)
    VALUES(?,?,?,?,?,?,?,?) RETURNING id');
$place=$db->prepare('INSERT INTO section_photo(section_id,slot,asset_id,alt,caption) VALUES(?,?,?,?,?)');
$assets=[];$count=0;
foreach ($db->query('SELECT id,pattern,fields FROM content_section ORDER BY id FOR UPDATE') as $block) {
    $fields=json_decode($block['fields'],true,512,JSON_THROW_ON_ERROR);
    preg_match_all(PHOTO_PATTERN,$block['pattern'],$matches);
    foreach (photoSlots($block['pattern']) as $n=>$indices) {
        if (count($indices)!==6 || !preg_match('/width="(\d+)" height="(\d+)"/',$matches[0][$n],$size)) {
            throw new Exception('Unexpected image layout in section '.$block['id']);
        }
        [$url,$alt,$caption,$credit,$source,$label]=array_map(fn($i)=>$fields[$i]['value'],$indices);
        if (!preg_match('~^https://(commons|upload)\.wikimedia\.org/~',$url) ||
            !str_starts_with($source,'https://commons.wikimedia.org/') || $label!=='via Wikimedia Commons') {
            throw new Exception('Review the source in section '.$block['id']);
        }
        $key=rawurldecode($url);
        if (!isset($assets[$key])) {
            $title=str_replace('_',' ',pathinfo(parse_url($key,PHP_URL_PATH),PATHINFO_FILENAME));
            $title=preg_replace('~ - geograph\.org\.uk - \d+$~','',$title);
            $insert->execute([$title,$alt,$caption,preg_replace('/\s*·\s*$/u','',$credit),$source,$url,$size[1],$size[2]]);
            $assets[$key]=['id'=>$insert->fetchColumn(),'credit'=>$credit,'source'=>rawurldecode($source),'alt'=>$alt,'caption'=>$caption];
        }
        $a=$assets[$key];
        if ($a['credit']!==$credit || $a['source']!==rawurldecode($source)) throw new Exception('Conflicting image credits');
        $place->execute([$block['id'],$n,$a['id'],$alt===$a['alt']?'':$alt,$caption===$a['caption']?'':$caption]);
        $count++;
    }
}
if ($count!==43 || count($assets)!==28) throw new Exception('Check the photograph inventory before importing.');
$db->commit();
echo count($assets)." photographs and $count placements imported.\n";
