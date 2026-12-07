<?php

declare(strict_types=1);

final class DeliveryProofStorage
{
    private const MAX_BYTES = 5 * 1024 * 1024;
    private const TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    private string $directory;

    public function __construct(string $directory)
    {
        $resolved = realpath($directory);
        $webRoots = [dirname(__DIR__, 2), $_SERVER['DOCUMENT_ROOT'] ?? ''];
        if ($resolved === false || !is_dir($resolved) || !is_writable($resolved) || is_link($directory)) {
            throw new RuntimeException('Private proof storage is unavailable.');
        }
        $candidate = $this->normalize($resolved);
        foreach ($webRoots as $root) {
            if ($root === '' || ($rootPath = realpath($root)) === false) {
                continue;
            }
            $parent = $this->normalize($rootPath);
            if ($candidate === $parent || str_starts_with($candidate, $parent . '/')) {
                throw new RuntimeException('Delivery proofs require storage outside the web root.');
            }
        }
        $this->directory = $resolved;
    }

    private function normalize(string $path): string
    {
        $path = rtrim(str_replace('\\', '/', $path), '/');
        return DIRECTORY_SEPARATOR === '\\' ? strtolower($path) : $path;
    }

    public static function readUpload(array $upload): string
    {
        $path = $upload['tmp_name'] ?? null;
        if (($upload['error'] ?? null) !== UPLOAD_ERR_OK || !is_string($path) || !is_uploaded_file($path)) {
            throw new RuntimeException('A photo upload is required.', 422);
        }
        $contents = file_get_contents($path, false, null, 0, self::MAX_BYTES + 1);
        if ($contents === false || strlen($contents) > self::MAX_BYTES) {
            throw new RuntimeException('The proof photo must be no larger than 5 MB.', 422);
        }
        return $contents;
    }

    public function store(string $bytes): string
    {
        if ($bytes === '' || strlen($bytes) > self::MAX_BYTES) {
            throw new RuntimeException('The proof photo must be no larger than 5 MB.', 422);
        }
        $image = @getimagesizefromstring($bytes);
        $mime = (new finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        if (!$image || !isset(self::TYPES[$mime]) || $image['mime'] !== $mime
            || $image[0] < 1 || $image[1] < 1 || $image[0] > 6000 || $image[1] > 6000) {
            throw new RuntimeException('Upload a valid JPEG, PNG or WebP photo within 6000 × 6000 pixels.', 422);
        }
        $name = bin2hex(random_bytes(24)) . '.' . self::TYPES[$mime];
        $path = $this->directory . DIRECTORY_SEPARATOR . $name;
        $file = @fopen($path, 'xb');
        if ($file === false) {
            throw new RuntimeException('Could not save the proof photo.');
        }
        try {
            $written = fwrite($file, $bytes);
        } finally {
            fclose($file);
        }
        if (DIRECTORY_SEPARATOR !== '\\' && !@chmod($path, 0600)) {
            $this->remove($name);
            throw new RuntimeException('Could not restrict access to the proof photo.');
        }
        if ($written !== strlen($bytes)) {
            $this->remove($name);
            throw new RuntimeException('Could not save the proof photo.');
        }
        return $name;
    }

    public function read(string $name): array
    {
        $path = $this->path($name);
        $bytes = @file_get_contents($path, false, null, 0, self::MAX_BYTES + 1);
        if ($bytes === false || strlen($bytes) > self::MAX_BYTES) {
            throw new RuntimeException('Proof photo is unavailable.', 404);
        }
        return ['bytes' => $bytes, 'content_type' => array_search(pathinfo($name, PATHINFO_EXTENSION), self::TYPES, true)];
    }

    public function remove(string $name): void
    {
        $path = $this->path($name);
        if (is_file($path) && !@unlink($path)) {
            error_log('Could not clean up a private delivery proof file.');
        }
    }

    private function path(string $name): string
    {
        if (!preg_match('/\A[a-f0-9]{48}\.(jpg|png|webp)\z/', $name)) {
            throw new RuntimeException('Proof photo is unavailable.', 404);
        }
        $path = $this->directory . DIRECTORY_SEPARATOR . $name;
        if (is_link($path)) {
            throw new RuntimeException('Proof photo is unavailable.', 404);
        }
        return $path;
    }
}
