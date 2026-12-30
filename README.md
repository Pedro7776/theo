# Carinho no Theo

Mini-jogo web mobile-first (React 18 + TypeScript + Tailwind + Vite).

```bash
npm install
npm run dev        # desenvolvimento
npm run build      # gera ./dist  (Cloudflare Pages: build = npm run build, output = dist)
```

Nome do cachorro: edite `DOG_NAME` em `src/config.ts`.

## Checklist de arquivos

`public/images/` (PNG com fundo transparente — sem eles entra um SVG automático):
- [ ] dog-normal.png · [ ] dog-pet.png · [ ] dog-sleepy.png · [ ] dog-sleep.png · [ ] dog-lying.png
- [ ] apple-whole.png · [ ] apple-slices.png
- [ ] lamp-on.png · [ ] lamp-off.png (mesmas dimensões/enquadramento)
- [ ] hand.png (dedos apontando para a direita)
- [ ] drink.png (garrafa de gengibirra) · [ ] ball.png (bolinha)

`public/sounds/` (sem eles entra som sintetizado):
- [ ] pop.mp3 · [ ] chop.mp3 · [ ] eat.mp3 · [ ] drink.mp3 · [ ] pet-happy.mp3 · [ ] switch.mp3 · [ ] snore.mp3

## Tela "Entrar no Robô" (3D)

- Renderizador WebGL2 próprio (`src/utils/gl3d.ts`) e leitor de GLB (`src/utils/glb.ts`), sem dependências novas.
- Modelos em `public/models/` (convertidos e reduzidos com os scripts em `tools/`, precisam de Python + numpy/scipy/PIL).
- Setas do teclado (ou WASD) e os botões na tela movem o cachorro.

### Créditos
- Asuka: "Asuka Langley (Evangelion) T-Pose 3D Model" por Alina Ricci (https://sketchfab.com/aricci9), licença CC BY 4.0 — https://sketchfab.com/3d-models/asuka-langley-evangelion-t-pose-3d-model-062cd48300004ad4b07174337276daec
- Eva-01 (cenário): modelo fornecido pelo autor do jogo.

## Luta: Eva-01 contra o Sachiel

- Botão "Entrar no Eva" na ponte (chegue perto do Eva) leva para a luta. Controles: setas, Z soco, X chute, C defesa, V Campo AT (ou os botões na tela).
- Os modelos têm esqueleto: `tools/convert_sachiel.py` e `tools/convert_eva_battle.py` geram os `.skm` (ver `tools/skm.py`); as poses e golpes estão em `src/game/moves.ts`.
- Sachiel: "Angel Sachiel (rigged)" por Rainbow_Slakot (https://sketchfab.com/Rainbow_Slakot), CC BY 4.0 — https://sketchfab.com/3d-models/angel-sachiel-rigged-a871da516e4b43168b5b1a3b6519cd2f
