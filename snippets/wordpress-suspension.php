<?php
/**
 * Plugin Name: Estado del servicio
 * Description: Muestra una página de suspensión si el servicio del sitio está suspendido por falta de pago.
 *
 * Instalación: copiar este archivo en wp-content/mu-plugins/ (los "must-use" no se pueden desactivar desde el panel).
 * Reemplaza URL_PANEL y TOKEN con los valores del contrato (el panel los muestra ya completos).
 */
if (!defined('ABSPATH')) exit;

define('GC_URL_PANEL', 'URL_PANEL');
define('GC_TOKEN', 'TOKEN');

add_action('plugins_loaded', function () {
    if (defined('WP_CLI') && WP_CLI) return;
    $estado = get_transient('gc_estado_servicio');
    if ($estado === false) {
        $r = wp_remote_get(GC_URL_PANEL . '/api/estado/' . GC_TOKEN, ['timeout' => 4]);
        // Si el panel no responde, el sitio sigue funcionando (falla abierta).
        $estado = (!is_wp_error($r) && wp_remote_retrieve_response_code($r) === 200)
            ? json_decode(wp_remote_retrieve_body($r), true) : ['activo' => true];
        set_transient('gc_estado_servicio', $estado, 5 * MINUTE_IN_SECONDS);
    }
    if (empty($estado['activo'])) {
        status_header(503);
        header('Retry-After: 86400');
        $msg = esc_html($estado['mensaje'] ?? 'Sitio temporalmente suspendido.');
        echo "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Sitio suspendido</title><meta name='robots' content='noindex'><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f3ef;font-family:system-ui,sans-serif;color:#222}.c{max-width:520px;padding:40px;text-align:center}h1{font-size:24px}p{color:#555;line-height:1.6}</style></head><body><div class='c'><div style='font-size:44px'>⏸</div><h1>Sitio temporalmente suspendido</h1><p>{$msg}</p></div></body></html>";
        exit;
    }
}, 0);
