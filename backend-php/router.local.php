<?php
declare(strict_types=1);

$path = rawurldecode(
    parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/'
);

$path = str_replace('\\', '/', $path);

// Match the deployment restrictions while allowing public images and uploads.
if (
    preg_match('~(?:^|/)(?:\.|tests(?:/|$)|scripts(?:/|$)|database(?:/|$)|logs(?:/|$)|backups(?:/|$)|dumps(?:/|$))~i', $path) ||
    preg_match('~/(?:credentials|secrets)\.json$~i', $path) ||
    preg_match('~/(?:database|DatabaseConnectionConfig|router\.local|test|local-runtime-[^/]+)\.php(?:/|$)~i', $path) ||
    preg_match('~\.(?:env(?:\..*)?|ini|sql(?:\..*)?|dump(?:\..*)?|sqlite3?|bak|backup|log|pem|key|p12|pfx|local|zip|tar(?:\.gz)?|tgz)$~i', $path) ||
    preg_match('~/(?:images|uploads)/.*\.(?:php[0-9]*|phtml|phar)(?:/|$)~i', $path)
) {
    http_response_code(403);
    exit('Forbidden');
}

// Allow normal PHP endpoints and public assets.
return false;