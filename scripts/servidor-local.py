#!/usr/bin/env python3
"""Servidor local para testar o cardápio no computador e no celular (mesmo Wi-Fi).

Uso: python3 scripts/servidor-local.py [porta]      (padrão: 5173)

Diferença do `python3 -m http.server`: manda `Cache-Control: no-store`. Assim o celular
sempre busca a versão mais nova dos arquivos, em vez de guardar tema.css e menu.json por horas.
"""
import http.server
import socket
import sys


class SemCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Servidor(http.server.ThreadingHTTPServer):
    # atende IPv4 e IPv6 (localhost e o IP do Wi-Fi)
    address_family = socket.AF_INET6

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    with Servidor(("::", porta), SemCache) as servidor:
        print(f"Servindo em http://localhost:{porta}/ (sem cache)", flush=True)
        servidor.serve_forever()
