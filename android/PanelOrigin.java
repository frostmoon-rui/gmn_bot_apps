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
}
