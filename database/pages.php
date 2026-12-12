<?php
declare(strict_types=1);
require_once __DIR__.'/maps.php';
require_once __DIR__.'/media.php';

function pageEscape(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

function pageUrl(string $value, bool $image=false): bool {
    if ($value==='' || preg_match('~[\x00-\x20\x7f\\\\]~u',$value) || str_starts_with($value,'//')) return false;
    if (preg_match('~^https?://~i',$value)) return (bool)parse_url($value,PHP_URL_HOST);
    if (!$image && preg_match('~^(mailto|tel):.+~i',$value)) return true;
    return !preg_match('~^[^/?#]*:~',$value);
}

function pageField(array $field,string $kind,string $path): string {
    $value=$field['value'];
    if ($field['type']==='date') {
        $date=new DateTimeImmutable($value);
        return '<time datetime="'.$date->format('Y-m-d').'">'.$date->format('j F Y').'</time>';
    }
    if (in_array($field['type'],['src','href'],true)) {
        if (!pageUrl($value,$field['type']==='src')) throw new RuntimeException('Invalid page URL');
        if (in_array($kind,['header','footer'],true) && preg_match('~^[a-z0-9-]+(?:/|\.html)~',$value)) {
            $value=($path==='index.html'?'':'../').$value;
        }
    }
    // Preserve single-line illustration wrappers used by the directory renderer.
    return str_replace(["\r","\n"],['','&#10;'],pageEscape($value));
}

function pageSection(array $block,string $path,array $assets): string {
    $kind=$block['kind'];
    $html=preg_replace_callback('/@@DH(\d+)@@/',function($match) use ($block,$path,$kind) {
        return pageField($block['fields'][(int)$match[1]],$kind,$path);
    },$block['pattern']);
    if ($kind==='header' || ($kind==='footer' && in_array($path,['town/ghost-stories.html','residents/local-services.html'],true))) {
        $current='<a href="'.($path==='index.html'?'':'../').$path.'">';
        $html=str_replace($current,substr($current,0,-1).' class="active" aria-current="page">',$html);
    }
    $extra='';
    $photos=array_column($block['photos']??[],null,'slot');
    $slot=0;
    $html=preg_replace_callback(PHOTO_PATTERN,function() use (&$slot,&$photos,$assets) {
        $p=$photos[$slot]??null;
        unset($photos[$slot++]);
        return $p ? photoFigure($assets[$p['asset_id']],$p) : '';
    },$html);
    ksort($photos);
    foreach ($photos as $p) $extra.=photoFigure($assets[$p['asset_id']],$p);
    foreach ($block['additions'] as $item) {
        $text=pageEscape($item['text']);
        $extra.=match($item['type']) {
            'paragraph'=>'<p>'.nl2br($text,false).'</p>',
            'heading'=>'<h3>'.$text.'</h3>',
            'link'=>'<p><a href="'.pageField(['value'=>$item['url'],'type'=>'href'],$kind,$path).'">'.$text.'</a></p>',
            default=>throw new RuntimeException('Invalid paragraph type')
        };
    }
    if ($extra!=='') {
        $end=$kind==='credits'?'</details>':'</section>';
        $pos=strrpos($html,$end);
        $html=$pos===false ? $html.$extra : substr_replace($html,$extra,$pos,0);
    }
    return $html;
}

function pageBlocks(PDO $db,string $path): array {
    $stmt=$db->prepare("SELECT to_jsonb(s) FROM content_section s WHERE page IN (?, '@shared') ORDER BY page,position");
    $stmt->execute([$path]);
    return placedPhotos($db,array_map(fn($row)=>json_decode($row,true,512,JSON_THROW_ON_ERROR),$stmt->fetchAll(PDO::FETCH_COLUMN)));
}

function pageBody(PDO $db,array $blocks,string $path,bool $preview=false): string {
    $assets=pagePhotos($db,$blocks,$preview);
    $parts=[];
    $sections=[];
    foreach ($blocks as $block) {
        $html=pageSection($block,$path,$assets);
        if (in_array($block['kind'],['section','intro','custom'],true)) $sections[]=$html;
        else $parts[$block['kind']]=$html;
    }
    foreach (['header','hero','credits','footer','filters'] as $kind) {
        if (!isset($parts[$kind])) throw new RuntimeException('Incomplete page');
    }
    $filters=str_starts_with($path,'visit/')?$parts['filters']:'';
    return $parts['header'].$parts['hero'].'<main id="main" class="wrap">'.
        $filters.implode("\n",$sections).$parts['credits'].'</main>'.$parts['footer'];
}

function contentPage(PDO $db,string $template,string $path): string {
    $start=strpos($template,'<a class="skip"');
    $end=strpos($template,'</footer>');
    if ($start===false || $end===false) throw new RuntimeException('Page shell missing');
    $html=substr_replace($template,withMap($db,pageBody($db,pageBlocks($db,$path),$path),$path),$start,$end+9-$start);
    return str_contains($template,'<!--dh-listing ') ? renderPage($html,loadRows($db,$path)) : $html;
}
