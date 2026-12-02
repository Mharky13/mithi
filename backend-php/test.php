<?php
header('Access-Control-Allow-Origin: http://localhost:5173');
header('Content-Type: application/json');
echo json_encode([
    'status' => 'OK',
    'message' => 'Backend is working!',
    'php_version' => PHP_VERSION,
    'time' => date('Y-m-d H:i:s')
]);
