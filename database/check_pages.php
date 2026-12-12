<?php
// Run against a freshly imported disposable copy before publishing any edits.
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/listings.php';
$db=new PDO('pgsql:host=/var/run/postgresql;dbname=dh_editor_trial');
function normal($s) {
    $s=preg_replace('~<!--.*?-->~s','',$s);
    return preg_replace('~\s+~u',' ',preg_replace('~>\s+<~','><',html_entity_decode($s,ENT_QUOTES|ENT_HTML5)));
}
$n=0;
foreach ($db->query("SELECT path FROM content_page WHERE path<>'@shared' ORDER BY path")->fetchAll(PDO::FETCH_COLUMN) as $path) {
    $template=file_get_contents('/srv/discover-highworth/current/'.$path);
    $before=str_contains($template,'<!--dh-listing ')?renderPage($template,loadRows($db,$path)):$template;
    $after=contentPage($db,$template,$path);
    $a=normal($before); $b=normal($after);
    if ($a!==$b) {
        $i=0;while(($a[$i]??null)===($b[$i]??null))$i++;
        echo $path,' ',substr($a,$i-30,92),' vs ',substr($b,$i-30,92),"\n";
    } else $n++;
}
echo "Matched $n pages\n";
exit($n!==20?1:0);
