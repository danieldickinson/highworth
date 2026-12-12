<?php
declare(strict_types=1);
require_once __DIR__.'/media.php';
if (PHP_SAPI==='cli') exit;
if (!preg_match('~^/media/([a-f0-9]{64})-(small|large)\.webp$~D',$_SERVER['DOCUMENT_URI'],$m)) {
    http_response_code(404);exit;
}
try {
    $db=new PDO('pgsql:host=/var/run/postgresql;dbname=discover_highworth;connect_timeout=2','highworth_web');
    $stmt=$db->prepare("SELECT {$m[2]} FROM public_photo_image WHERE fingerprint=?");
    $stmt->execute([$m[1]]);
    $stream=$stmt->fetchColumn();
    if ($stream===false) {http_response_code(404);exit;}
    header('Content-Type: image/webp');
    header('ETag: "'.$m[1].'-'.$m[2].'"');
    if (($_SERVER['HTTP_IF_NONE_MATCH']??'')==='"'.$m[1].'-'.$m[2].'"') {
        http_response_code(304);exit;
    }
    fpassthru($stream);
} catch (Throwable $error) {
    error_log('Photo unavailable: '.$error->getMessage());
    http_response_code(503);
}
