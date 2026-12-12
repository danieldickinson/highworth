<?php
declare(strict_types=1);
require_once __DIR__.'/../database/pages.php';

function getPage(string $path, bool $lock=false): array {
    global $db;
    $result=rows("SELECT to_jsonb(p) FROM content_page p WHERE path=?".($lock?' FOR UPDATE':''),[$path]);
    requireInput(count($result)===1,'Page not found.');
    $page=$result[0];
    $page['sections']=placedPhotos($db,rows("SELECT to_jsonb(s) FROM content_section s WHERE page=? ORDER BY position",[$path]));
    return $page;
}

function publicPageData(array $page): array {
    foreach ($page['sections'] as &$section) {
        $section['listings']=substr_count($section['pattern'],'<!--dh-listing ');
        $section['mapFields']=mapFields($section['pattern']);
        $section['photoSlots']=photoSlots($section['pattern']);
        unset($section['pattern']);
    }
    return $page;
}

function pageText(mixed $value): string {
    requireInput(is_string($value) && mb_strlen($value)<=30000 && !str_contains($value,"\0"),'Check the length and format of the page text.');
    return $value;
}

function updatePage(array $input,bool $preview): array {
    global $db;
    $path=$input['path'];
    $old=getPage($path,!$preview);
    requireInput($old['version']===$input['version'],'Another edit was published. Reload this page before publishing again.');
    requireInput(is_array($input['sections']) && array_is_list($input['sections']) && $input['sections'],'Invalid section list.');
    $original=array_column($old['sections'],null,'id');
    $blocks=[];
    foreach ($input['sections'] as $index=>$submitted) {
        requireInput(is_array($submitted['fields']) && array_is_list($submitted['fields']) &&
                     is_array($submitted['additions']) && array_is_list($submitted['additions']),'Invalid section fields.');
        $id=$submitted['id']??null;
        if ($id===null) {
            requireInput($path!=='@shared','Choose an editorial page for a new section.');
            $block=['kind'=>'custom','title'=>'New section','page'=>$path,'id'=>null,
                    'pattern'=>'<section class="block"><div class="section-head"><h2>@@DH0@@</h2></div></section>',
                    'fields'=>[['label'=>'Section heading','type'=>'text','value'=>'']]];
        } else {
            requireInput(isset($original[$id]),'Unknown or repeated section.');
            $block=$original[$id];
            unset($original[$id]);
        }
        requireInput(count($submitted['fields'])===count($block['fields']),'Unexpected fields in this section.');
        $managed=array_merge(mapFields($block['pattern']),...photoSlots($block['pattern']));
        $block['photos']=photoPlacements($block,$submitted['photos']??$block['photos']??[]);
        foreach ($block['fields'] as $i=>$field) {
            if (in_array($i,$managed,true)) continue;
            $value=pageText($submitted['fields'][$i]['value']);
            if ($value===$field['value'] && $id!==null) continue;
            if (in_array($field['type'],['href','src'],true)) {
                requireInput(pageUrl($value,$field['type']==='src'),'Check the link or image URL in '.$block['title'].'.');
            }
            if ($field['type']==='date') checkedDate($value);
            if (in_array($field['label'],['Section heading','Page heading','Link text'],true)) {
                requireInput(trim($value)!=='','Headings and link labels need text.');
            }
            $block['fields'][$i]['value']=$value;
        }
        $block['additions']=[];
        foreach ($submitted['additions'] as $item) {
            requireInput(in_array($block['kind'],['section','custom','credits','intro'],true),'This section has a fixed layout.');
            requireInput(in_array($item['type'],['paragraph','heading','link'],true),'Unknown content type.');
            $text=pageText($item['text']);
            requireInput(trim($text)!=='','Fill in or remove empty paragraphs and links.');
            $url=$item['type']==='link'?pageText($item['url']):'';
            if ($item['type']==='link') requireInput(pageUrl($url),'Check the destination of the new link.');
            $block['additions'][]=['type'=>$item['type'],'text'=>$text,'url'=>$url];
        }
        $block['position']=$index+1;
        $blocks[]=$block;
    }
    foreach ($original as $missing) requireInput($missing['kind']==='custom','A required section is missing.');
    if ($path!=='@shared') {
        requireInput($blocks[0]['kind']==='hero' && end($blocks)['kind']==='credits','Keep the introduction first and credits last.');
    }
    // Render before committing too, so an invalid combination never replaces a live page.
    $target=$path==='@shared'?'visit/pub-guide.html':$path;
    $other=$path==='@shared'?$target:'@shared';
    $body=pageBody($db,array_merge($blocks,getPage($other)['sections']),$target,true);
    if (str_contains($body,'<!--dh-listing ')) {
        $body=renderPage($body,loadRows($db,$target));
    }
    if ($preview) return ['html'=>withMap($db,$body,$target),'path'=>$target];
    query('INSERT INTO content_revision(page,version,sections) VALUES(?,?,?)',[$path,$old['version'],encode($old['sections'])]);
    foreach ($original as $missing) query("DELETE FROM content_section WHERE page=? AND id=? AND kind='custom'",[$path,$missing['id']]);
    foreach ($blocks as $block) {
        $fields=encode($block['fields']);
        $additions=encode($block['additions']);
        if ($block['id']===null) {
            $block['id']=query("INSERT INTO content_section(page,position,kind,title,pattern,fields,additions) VALUES(?,?,'custom',?,?,?,?) RETURNING id",
                  [$path,$block['position'],$block['title'],$block['pattern'],$fields,$additions])->fetchColumn();
        } else {
            query('UPDATE content_section SET position=?,fields=?,additions=? WHERE page=? AND id=?',
                  [$block['position'],$fields,$additions,$path,$block['id']]);
        }
        query('DELETE FROM section_photo WHERE section_id=?',[$block['id']]);
        foreach ($block['photos'] as $photo) {
            query('INSERT INTO section_photo(section_id,slot,asset_id,alt,caption) VALUES(?,?,?,?,?)',
                [$block['id'],$photo['slot'],$photo['asset_id'],$photo['alt'],$photo['caption']]);
        }
    }
    query('UPDATE content_page SET version=version+1,updated_at=now() WHERE path=?',[$path]);
    return publicPageData(getPage($path));
}
