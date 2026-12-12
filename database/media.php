<?php
declare(strict_types=1);

const PHOTO_PATTERN='~<figure class="photo">.*?</figure>~s';

// Keep the council map and crest separate from editorial photographs.
function photoSlots(string $pattern): array {
    preg_match_all(PHOTO_PATTERN,$pattern,$matches);
    return array_map(function($figure) {
        preg_match_all('/@@DH(\d+)@@/',$figure,$m);
        return array_map('intval',$m[1]);
    },$matches[0]);
}

function photoFigure(array $asset,array $placement=[]): string {
    $src=$asset['external_url'];
    $variants='';
    if (!$src) {
        $base='/media/'.$asset['fingerprint'];
        $src=$base.'-large.webp';
        $wide=(int)$asset['width'];
        $compact=(int)round($wide*min(1,800/max($wide,$asset['height'])));
        if ($compact>0 && $compact<$wide) {
            $variants=' srcset="'.$base.'-small.webp '.$compact.'w, '.$src.' '.$wide.'w" sizes="(max-width: 850px) 94vw, 1100px"';
        }
    }
    if (!$asset['external_url']) $variants.=' style="height:auto;object-fit:contain"';
    $caption=($placement['caption']??'')!==''?$placement['caption']:$asset['caption'];
    $alt=($placement['alt']??'')!==''?$placement['alt']:$asset['alt'];
    $credit=pageEscape($asset['credit']);
    if ($asset['source']!=='') {
        $credit.=' · <a href="'.pageEscape($asset['source']).'">'.($asset['external_url']?'via Wikimedia Commons':'Source').'</a>';
    }
    return '<figure class="photo"><img src="'.pageEscape($src).'" alt="'.pageEscape($alt).
        '" loading="lazy" width="'.(int)$asset['width'].'" height="'.(int)$asset['height'].'"'.$variants.'>'.
        '<figcaption>'.pageEscape($caption).' <span class="credit">'.$credit.'</span></figcaption></figure>';
}

function placedPhotos(PDO $db,array $sections): array {
    $ids=array_filter(array_column($sections,'id'));
    if (!$ids) return $sections;
    $stmt=$db->prepare('SELECT section_id,slot,asset_id,alt,caption FROM section_photo WHERE section_id=ANY(?::bigint[]) ORDER BY slot');
    $stmt->execute(['{'.implode(',',$ids).'}']);
    $photos=[];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $id=$row['section_id'];unset($row['section_id']);
        $photos[$id][]=$row;
    }
    foreach ($sections as &$s) $s['photos']=$photos[$s['id']]??[];
    return $sections;
}

function pagePhotos(PDO $db,array $sections,bool $preview): array {
    $ids=[];
    foreach ($sections as $s) foreach ($s['photos']??[] as $photo) $ids[]=(int)$photo['asset_id'];
    if (!$ids) return [];
    $table=$preview?'media_asset':'public_photo';
    $stmt=$db->prepare("SELECT to_jsonb(m) FROM $table m WHERE id=ANY(?::bigint[])");
    $stmt->execute(['{'.implode(',',$ids).'}']);
    $photos=[];
    foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $row) {
        $photo=json_decode($row,true,512,JSON_THROW_ON_ERROR);
        $photos[$photo['id']]=$photo;
    }
    return $photos;
}
