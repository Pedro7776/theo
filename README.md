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
