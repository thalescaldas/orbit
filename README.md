# Orbit

Organizador de tarefas, metas e XP do Astromelya. App estático em `public/orbit/`,
publicado em `/orbit`.

Para rodar localmente:

```bash
python3 -m http.server 8080 --directory public
```

Depois abra http://localhost:8080/orbit/.

Importado de `thalescaldas/astromelya` (`public/orbit/`, commit `f490e60`).

## Via Láctea (protótipo)

Primeiro protótipo jogável de exploração espacial do Astromelya: órbita baixa,
descida assistida, caminhada até a borda de uma cratera e decolagem, tudo na
mesma cena lunar. Canvas 2D e módulos JavaScript, sem build, em
`public/via-lactea/`, publicado em `/via-lactea`.

Com o servidor acima rodando, abra http://localhost:8080/via-lactea/.

- Voo: <kbd>A</kbd>/<kbd>D</kbd> ou setas giram, <kbd>W</kbd>/<kbd>↑</kbd> dá impulso, <kbd>S</kbd>/<kbd>↓</kbd> freia.
- <kbd>E</kbd> inicia a descida perto da zona de pouso, desembarca, embarca e decola.
- A pé: <kbd>A</kbd>/<kbd>D</kbd> andam e <kbd>Espaço</kbd> salta. <kbd>M</kbd> liga ou desliga o som.
