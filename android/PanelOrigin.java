package com.frostmoonrui.gmnpanel;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Pure Java policy; no DNS requests or Android state. */
final class PanelOrigin {
    private PanelOrigin() {}

    static URI parse(String address) {
        if (address == null) return null;
        try {
            URI uri = new URI(address).parseServerAuthority();
            String scheme = uri.getScheme();
            if (!"https".equals(scheme) && !"http".equals(scheme)) return null;
            if (uri.getHost() == null || uri.getRawUserInfo() != null ||
                uri.getRawAuthority().endsWith(":") || uri.getPort() == 0 ||
                uri.getPort() > 65535 || uri.getHost().equalsIgnoreCase("launcher.invalid")) return null;
            return uri;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private static boolean local(String host) {
        host = host.toLowerCase(Locale.ROOT);
        if (host.equals("localhost") || host.equals("[::1]") ||
            host.matches("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:local|localhost)")) return true;
        String[] octets = host.split("\\.", -1);
        if (octets.length != 4) return false;
        for (String part : octets) {
            if (!part.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(part) > 255) return false;
        }
        int a = Integer.parseInt(octets[0]), b = Integer.parseInt(octets[1]);
        return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
    }

    static boolean initial(URI uri) {
        return uri != null && uri.getRawQuery() == null && uri.getRawFragment() == null &&
            ("".equals(uri.getRawPath()) || "/".equals(uri.getRawPath())) &&
            ("https".equals(uri.getScheme()) || local(uri.getHost()));
    }

    private static int port(URI uri) {
        return uri.getPort() >= 0 ? uri.getPort() : ("https".equals(uri.getScheme()) ? 443 : 80);
    }

    static boolean same(URI panel, URI target) {
        return panel != null && target != null && panel.getScheme().equals(target.getScheme()) &&
            panel.getHost().equalsIgnoreCase(target.getHost()) && port(panel) == port(target);
    }

    static String originRoot(URI panel) {
        if (panel == null) return null;
        URI validated = parse(panel.toString());
        if (validated == null) return null;
        return validated.getScheme() + "://" + validated.getRawAuthority() + "/";
    }

    static String escapeHtml(String value) {
        if (value == null) return "";
        StringBuilder out = new StringBuilder(value.length() + 16);
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '&': out.append("&amp;"); break;
                case '<': out.append("&lt;"); break;
                case '>': out.append("&gt;"); break;
                case '"': out.append("&quot;"); break;
                case '\'': out.append("&#39;"); break;
                default:
                    if (c >= 0x20 && c != 0x7f) out.append(c);
                    break;
            }
        }
        return out.toString();
    }

    static String errorHtml(URI panel, String reason, int code) {
        String root = originRoot(panel);
        String retryHref = root != null ? root : "https://launcher.invalid/";
        String shownOrigin = root != null ? root : "Unknown origin";
        String safeReason = (reason == null || reason.trim().isEmpty()) ? "Panel unavailable" : reason.trim();
        if (safeReason.length() > 160) safeReason = safeReason.substring(0, 160);
        String detail = code != 0 ? safeReason + " (Code " + code + ")" : safeReason;
        return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
            "<title>GMN Panel</title><style>" +
            "*{box-sizing:border-box}:root{color-scheme:dark;font:15px/1.6 system-ui,sans-serif;color:#f1f6ff;background:#0c101b}" +
            "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px}" +
            "main{width:min(100%,440px);background:#121b2b;border:1px solid #30415a;border-radius:18px;padding:24px}" +
            "h1{margin:0 0 8px;font-size:20px}p,li{color:#a6b8d0;font-size:14px}code{color:#84e5cb;word-break:break-all}" +
            ".box{padding:11px;border-radius:10px;background:#0c1422;border:1px solid #30415a;margin:12px 0}" +
            ".actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}" +
            "a.btn{display:inline-flex;padding:10px 14px;border-radius:10px;text-decoration:none;font-weight:650;border:1px solid #364662;color:#f1f6ff;background:#0c1422}" +
            "a.btn.primary{background:#84e5cb;color:#0c2225;border-color:#84e5cb}</style></head><body><main>" +
            "<h1>Unable to reach GMN Panel</h1>" +
            "<div class=\"box\"><strong>" + escapeHtml(detail) + "</strong><br><code>" + escapeHtml(shownOrigin) + "</code></div>" +
            "<ul><li>Check Wi-Fi/mobile connectivity and Cloudflare Tunnel status.</li>" +
            "<li>Confirm your Cloudflare Access session and host service are active.</li>" +
            "<li>Verify the host TLS certificate and check if Cloudflare Tunnel uses HTTP/2 transport.</li></ul>" +
            "<div class=\"actions\"><a class=\"btn primary\" href=\"" + escapeHtml(retryHref) + "\">Retry connection</a>" +
            "<a class=\"btn\" href=\"https://launcher.invalid/\">Switch panel</a></div></main></body></html>";
    }
}
