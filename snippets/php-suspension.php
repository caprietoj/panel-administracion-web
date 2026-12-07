<?php
/**
 * Kill-switch para sitios PHP (no WordPress).
 * Incluir al inicio del index.php:   require __DIR__ . '/estado-servicio.php';
 * O de forma global en .htaccess:    php_value auto_prepend_file "/ruta/absoluta/estado-servicio.php"
 * Reemplaza URL_PANEL y TOKEN.
 */
(function () {
    $url = 'URL_PANEL/api/estado/TOKEN';
    $cache = sys_get_temp_dir() . '/estado_servicio_' . md5($url) . '.json';
    if (is_file($cache) && time() - filemtime($cache) < 300) {
        $estado = json_decode(file_get_contents($cache), true);
    } else {
        $ctx = stream_context_create(['http' => ['timeout' => 4, 'ignore_errors' => true]]);
        $body = @file_get_contents($url, false, $ctx);
        $estado = $body ? json_decode($body, true) : null;
        if (!is_array($estado) || !isset($estado['activo'])) $estado = ['activo' => true]; // falla abierta
        @file_put_contents($cache, json_encode($estado));
    }
    if (empty($estado['activo'])) {
        http_response_code(503);
        header('Retry-After: 86400');
        $msg = htmlspecialchars($estado['mensaje'] ?? 'Sitio temporalmente suspendido.');
        echo "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Sitio suspendido</title><meta name='robots' content='noindex'></head><body style='margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f3ef;font-family:system-ui,sans-serif'><div style='max-width:520px;padding:40px;text-align:center'><div style='font-size:44px'>⏸</div><h1>Sitio temporalmente suspendido</h1><p style='color:#555;line-height:1.6'>{$msg}</p></div></body></html>";
        exit;
    }
})();
