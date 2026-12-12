<?php
declare(strict_types=1);

function mapCatalogue(): array {
    return rows("SELECT to_jsonb(m) FROM map_location m ORDER BY layer, number");
}
function mapValue(mixed $value,string $label,int $max=2000): string {
    $value=trim(pageText($value));
    requireInput(mb_strlen($value)<=$max,"Shorten the $label to $max characters.");
    return $value;
}
function mapNumber(mixed $value,float $min,float $max,bool $integer=false): float|int {
    requireInput(is_numeric($value) && is_finite((float)$value) && $value>=$min && $value<=$max &&
        (!$integer || (int)$value==(float)$value),"Check the map position. Enter a number between $min and $max.");
    return $integer?(int)$value:(float)$value;
}
function saveLocation(array $data): array {
    $layer=$data['layer'];
    requireInput(in_array($layer,MAP_PATHS,true),'Choose a map.');
    $old=null;
    if (isset($data['id'])) {
        $old=rows('SELECT to_jsonb(m) FROM map_location m WHERE id=? FOR UPDATE',[$data['id']])[0]??null;
        requireInput($old && $old['version']===$data['version'] && $old['layer']===$layer,
            'Another edit was published. Refresh the locations before saving again.');
        $number=$old['number'];
    } else {
        requireInput(empty($data['version']),'Invalid location.');
        query('SELECT pg_advisory_xact_lock(hashtext(?))',['map-'.$layer]);
        $number=(int)query('SELECT coalesce(max(number),0)+1 FROM map_location WHERE layer=?',[$layer])->fetchColumn();
    }
    $name=mapValue($data['name'],'name',160);
    $note=mapValue($data['note'],'location note');
    $source=mapValue($data['source'],'source');
    requireInput($name!=='' && $source!=='','Enter a location name and the source of its position.');
    $checked=checkedDate($data['checked_on']??'');
    $kind=$data['kind'];
    $choices=['aed'=>['24h','restricted'],'bin'=>['bin'],'story'=>['area','building','unlocated']];
    requireInput(in_array($kind,$choices[$layer],true),'Choose a valid location type.');
    $x=$y=$lat=$lon=$lines=$anchor=null;
    if ($layer==='aed') {
        $x=mapNumber($data['x']??null,0,667,true);
        $y=mapNumber($data['y']??null,0,938,true);
    } elseif ($kind!=='unlocated') {
        $lat=mapNumber($data['latitude']??null,-85,85);
        $lon=mapNumber($data['longitude']??null,-180,180);
    }
    if ($layer==='story') {
        $anchor=mapValue($data['anchor']??'','story link',100)?:null;
        if ($anchor!==null) {
            requireInput(preg_match('/^[a-z0-9-]+$/D',$anchor)===1 &&
                query("SELECT 1 FROM content_section WHERE page='town/ghost-stories.html' AND pattern LIKE ?",
                    ['%<section class="block" id="'.$anchor.'"%'])->fetchColumn()!==false && $anchor!=='story-map',
                'Choose an existing story section or leave the story link blank.');
        }
        if ($kind==='area' && !empty($data['lines'])) {
            $roads=$data['lines'];
            requireInput(is_array($roads) && array_is_list($roads) && count($roads)<=20,'Check the road outlines.');
            foreach ($roads as $line) {
                requireInput(is_array($line) && array_is_list($line) && count($line)>=2 && count($line)<=500,'Each road needs between 2 and 500 points.');
                foreach ($line as $point) {
                    requireInput(is_array($point) && array_is_list($point) && count($point)===2,'Use latitude and longitude pairs for road outlines.');
                    foreach ([90,180] as $i=>$limit) {
                        requireInput(is_int($point[$i]) || is_float($point[$i]),'Use numbers for road coordinates.');
                        mapNumber($point[$i],-$limit,$limit);
                    }
                }
            }
            $lines=encode($roads);
        }
    }
    $words=preg_replace('~^(?:https://(?:www\.)?what3words\.com/|///)~i','',mapValue($data['words']??'','three-word address',120));
    $words=mb_strtolower($words);
    $verified=($data['verified']??false)===true;
    $evidence=mapValue($data['words_source']??'','address source');
    $date=empty($data['words_checked'])?null:checkedDate($data['words_checked']);
    if ($words!=='') {
        requireInput(!in_array($kind,['unlocated','area'],true),'Approximate and unlocated stories cannot have a three-word address.');
        requireInput(preg_match('/^\p{L}+(?:\.\p{L}+){2}$/uD',$words)===1,'Enter three words separated by full stops, with or without ///.');
    }
    if ($verified) {
        requireInput($words!=='' && $evidence!=='' && $date!==null,'Enter the address, verification source and date before confirming it.');
        if ($layer==='aed') requireInput(in_array($data['authority']??'',['council','guardian'],true),
            'Confirm who supplied the cabinet address.');
    }
    if ($old && $verified && $old['verified']) {
        $changed=$old['name']!==$name || $old['words']!==$words || $old['x']!==$x || $old['y']!==$y ||
            $old['latitude']!=$lat || $old['longitude']!=$lon || $old['words_source']!==$evidence ||
            $old['words_checked']!==$date || ($layer==='aed' && $old['authority']!==$data['authority']);
        requireInput(!$changed || ($data['reconfirmed']??false)===true,'Reconfirm the changed address on the what3words tab.');
    }
    requireInput(is_bool($data['published']),'Choose whether this location is published.');
    $published=$data['published'];
    if ($verified && $published) {
        requireInput(!query('SELECT 1 FROM map_location WHERE layer=? AND words=? AND verified AND published AND number<>?',
            [$layer,$words,$number])->fetchColumn(),'This address is already in use on this map.');
    }
    $authority=$layer==='aed' && in_array($data['authority']??'',['council','guardian'],true)?$data['authority']:null;
    $values=[$name,$note,$kind,$x,$y,$lat,$lon,$anchor,$lines,$source,$checked,$words?:null,
        $evidence?:null,$date,$verified?'true':'false',$authority,$published?'true':'false'];
    $columns='name,note,kind,x,y,latitude,longitude,anchor,lines,source,checked_on,words,words_source,words_checked,verified,authority,published';
    $params=implode(',',array_fill(0,count($values),'?'));
    if ($old) {
        query('INSERT INTO map_revision(location_id,version,previous_record) VALUES(?,?,?)',[$old['id'],$old['version'],encode($old)]);
        $id=query("UPDATE map_location SET ($columns)=($params),version=version+1,updated_at=now() WHERE id=? RETURNING id",
            [...$values,$old['id']])->fetchColumn();
    } else {
        $id=query("INSERT INTO map_location (layer,number,$columns,updated_at) VALUES(?,?,$params,now()) RETURNING id",
            [$layer,$number,...$values])->fetchColumn();
    }
    return ['items'=>mapCatalogue(),'id'=>(int)$id];
}
