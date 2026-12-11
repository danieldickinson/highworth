<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
try {
    $db = new PDO('pgsql:host=/var/run/postgresql;dbname=discover_highworth;connect_timeout=2',
                  'highworth_web', null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $sql = "SELECT json_build_object('schema_version', 1, 'records',
                COALESCE(jsonb_object_agg(listing_id, (to_jsonb(s) - 'listing_id' - 'venue_id') || jsonb_build_object('name',v.name)), '{}'::jsonb))
            FROM public.opening_schedule AS s JOIN public.venue v ON v.id=s.venue_id WHERE v.published";
    echo $db->query($sql)->fetchColumn();
} catch (PDOException $error) {
    http_response_code(503);
    echo '{"error":"Opening schedules are temporarily unavailable"}';
}
