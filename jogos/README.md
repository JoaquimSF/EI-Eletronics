# Noite de Jogos

Jogos de festa para jogar com os amigos, cada um no seu celular: **Cidade Dorme** e **Impostor**.

## Estrutura

| Arquivo | Para que serve |
|---|---|
| `index.html` | O jogo completo (tela inicial, Cidade Dorme e Impostor). Roda no claude.ai e em qualquer site. |
| `build-site.sh` | Gera `site/index.html`, a versão para hospedar (Netlify). Rode depois de mudar o `index.html`. |
| `site/index.html` | Arquivo que vai para a pasta "Noite de jogos" e para o Netlify. |
| `firestore.rules` | Regras de segurança do banco no Firebase (colar em Firestore → Regras). |
| `prototipos/` | Modelos e testes de visual e transições usados para aprovar o design. Não fazem parte do jogo. |

## Identidade de cada tela

- **Tela inicial:** estilo "Divertido" (amarelo, bordas grossas, cartas que viram ao arrastar).
- **Cidade Dorme:** "Quadro do caso" (mural de cortiça, polaroids, fichas). Entra com a transição da pasta confidencial.
- **Impostor:** "Silhuetas" (preto, silhuetas, "?" coral). Entra com a transição do holofote.

## Publicar uma atualização

1. `./build-site.sh`
2. Copiar `site/index.html` para a pasta "Noite de jogos".
3. No Netlify: site → Deploys → arrastar a pasta.
