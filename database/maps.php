<?php
declare(strict_types=1);

const MAP_PATHS = [
    'residents/defibrillators.html'=>'aed',
    'do/dog-walks.html'=>'bin',
    'town/ghost-stories.html'=>'story'
];

function publicLocations(PDO $db,string $layer): array {
    $stmt=$db->prepare('SELECT to_jsonb(m) FROM public_map_location m WHERE layer=? ORDER BY number');
    $stmt->execute([$layer]);
    $items=[];
    foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $row=json_decode($json,true,512,JSON_THROW_ON_ERROR);
        $item=array_intersect_key($row,array_flip(['number','name','note','kind','words']));
        if ($layer==='aed') {
            $item+=['id'=>$row['number'],'access'=>$row['kind'],'x'=>$row['x'],'y'=>$row['y']];
        } else {
            $item['coordinates']=$row['latitude']===null?null:[$row['latitude'],$row['longitude']];
            if ($layer==='story') {
                $item+=['id'=>'story-'.$row['number'],'anchor'=>$row['anchor'],'lines'=>$row['lines']];
            }
        }
        $items[]=$item;
    }
    return $items;
}

// Keep the original Page fields as an outage snapshot. Maps owns their live values.
function mapFields(string $pattern): array {
    preg_match_all('~(?:<li data-aed-id="[0-9]+">|<option value="(?:st-michaels|king-and-queen|cricklade-road|pentylands|home-farm)">)@@DH(\d+)@@~',$pattern,$m);
    return array_map('intval',$m[1]);
}

function withMap(PDO $db,string $html,string $path): string {
    $layer=MAP_PATHS[$path]??null;
    if (!$layer) return $html;
    $items=publicLocations($db,$layer);
    if ($layer==='aed') {
        $lists=['24h'=>'','restricted'=>''];
        foreach ($items as $item) {
            $label='<span class="aed-name">'.pageEscape($item['name']).'</span>';
            if ($item['words']) {
                $label.=' <a href="https://what3words.com/'.rawurlencode($item['words']).'">///'.pageEscape($item['words']).'</a>';
            }
            $lists[$item['access']].='<li data-aed-id="'.$item['id'].'">'.$label.'</li>';
        }
        foreach (['1'=>'24h','14'=>'restricted'] as $first=>$kind) {
            $html=preg_replace_callback('~<ul>\s*<li data-aed-id="'.$first.'">.*?</ul>~s',
                fn()=>'<ul>'.($lists[$kind]?:'<li>No locations currently listed.</li>').'</ul>',$html,1,$count);
            if ($count!==1) throw new RuntimeException('Missing AED list');
        }
        $html=str_replace('exact cabinet addresses have not been verified for this guide.',
            'Cabinet links appear only where the address has been checked against council or guardian information.',$html);
    } elseif ($layer==='story') {
        $options='';
        foreach ($items as $item) {
            $suffix=match($item['kind']) {'area'=>' — approximate setting','unlocated'=>' — location unconfirmed',default=>''};
            $options.='<option value="'.$item['id'].'">'.$item['number'].'. '.pageEscape($item['name']).$suffix.'</option>';
        }
        $html=preg_replace_callback('~(<select id="ghost-story-choice"><option value="">.*?</option>).*?</select>~s',
            fn($m)=>$m[1].$options.'</select>',$html,1,$count);
        if ($count!==1) throw new RuntimeException('Missing story selector');
        $html=str_replace('The two amber markers and highlighted roads','Amber markers and highlighted roads',$html);
        $html=str_replace('<strong>Home Farm is unlocated</strong> and has no map pin.',
            'Unconfirmed settings have no map pin.',$html);
    }
    $json=json_encode($items,JSON_THROW_ON_ERROR|JSON_HEX_TAG|JSON_HEX_AMP|JSON_UNESCAPED_UNICODE);
    return $html.'<script type="application/json" id="map-locations">'.$json.'</script>';
}
