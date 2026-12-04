#!/usr/bin/env python3
"""Normaliza um .glb para uso em realidade aumentada.

Uso: python3 scripts/normalizar-glb.py arquivo.glb largura_cm [saida.glb]

Deixa o modelo (1) no tamanho real, em metros, com a maior medida horizontal = largura_cm,
(2) centralizado no ponto de origem e (3) com a base apoiada em y=0 (em cima da mesa).
Sem isso, modelos baixados da internet costumam vir enormes ou deslocados do centro,
e na câmera do celular aparecem minúsculos e fora de posição.
Só usa a biblioteca padrão do Python.
"""
import itertools
import json
import struct
import sys


def matriz(no):
    """Matriz 4x4 (lista de linhas) de um nó glTF: T * R * S."""
    tx, ty, tz = no.get("translation", [0, 0, 0])
    qx, qy, qz, qw = no.get("rotation", [0, 0, 0, 1])
    sx, sy, sz = no.get("scale", [1, 1, 1])
    r = [
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ]
    escala = [sx, sy, sz]
    return [[r[i][j] * escala[j] for j in range(3)] + [t] for i, t in enumerate([tx, ty, tz])] + [[0, 0, 0, 1]]


def multiplica(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def aplica(m, p):
    return [sum(m[i][k] * v for k, v in enumerate(list(p) + [1])) for i in range(3)]


def caixa_do_mundo(gltf):
    """Menor e maior ponto do modelo inteiro, já com as transformações dos nós."""
    pontos = []

    def visita(i, pai):
        no = gltf["nodes"][i]
        m = multiplica(pai, matriz(no))
        if "mesh" in no:
            for prim in gltf["meshes"][no["mesh"]]["primitives"]:
                acc = gltf["accessors"][prim["attributes"]["POSITION"]]
                for canto in itertools.product(*zip(acc["min"], acc["max"])):
                    pontos.append(aplica(m, canto))
        for filho in no.get("children", []):
            visita(filho, m)

    identidade = [[1 if i == j else 0 for j in range(4)] for i in range(4)]
    for raiz in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        visita(raiz, identidade)
    return [min(p[i] for p in pontos) for i in range(3)], [max(p[i] for p in pontos) for i in range(3)]


def le_glb(caminho):
    dados = open(caminho, "rb").read()
    tamanho_json = struct.unpack("<I", dados[12:16])[0]
    return json.loads(dados[20:20 + tamanho_json]), dados[20 + tamanho_json:]


def grava_glb(caminho, gltf, resto):
    texto = json.dumps(gltf, separators=(",", ":")).encode()
    texto += b" " * (-len(texto) % 4)
    total = 12 + 8 + len(texto) + len(resto)
    with open(caminho, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(texto), b"JSON"))
        f.write(texto)
        f.write(resto)


def normaliza(entrada, largura_cm, saida):
    gltf, resto = le_glb(entrada)
    minimo, maximo = caixa_do_mundo(gltf)
    largura = max(maximo[0] - minimo[0], maximo[2] - minimo[2])
    fator = (largura_cm / 100) / largura
    centro_x = (minimo[0] + maximo[0]) / 2
    centro_z = (minimo[2] + maximo[2]) / 2

    # nó novo na raiz da cena: escala e leva o centro para a origem, com a base em y=0
    novo = len(gltf["nodes"])
    gltf["nodes"].append({
        "name": "AjusteDeTamanho",
        "scale": [fator] * 3,
        "translation": [-centro_x * fator, -minimo[1] * fator, -centro_z * fator],
        "children": list(gltf["scenes"][gltf.get("scene", 0)]["nodes"]),
    })
    gltf["scenes"][gltf.get("scene", 0)]["nodes"] = [novo]
    grava_glb(saida, gltf, resto)

    antes = [round(maximo[i] - minimo[i], 3) for i in range(3)]
    print(f"{entrada}: {antes} m (x, y, z) → largura {largura_cm} cm, centralizado, base no chão. Salvo em {saida}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    normaliza(sys.argv[1], float(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else sys.argv[1])
