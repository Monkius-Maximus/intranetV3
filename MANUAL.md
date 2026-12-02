# Manual da Intranet SEPLAG

Guia completo do repositório e da ferramenta — da instalação ao uso diário.
Complementa o [README.md](README.md) (visão técnica) e o [DEPLOY.md](DEPLOY.md)
(implantação detalhada).

---

## Índice

1. [Visão geral](#1-visão-geral)
2. [O repositório](#2-o-repositório)
3. [Rodar em modo de desenvolvimento](#3-rodar-em-modo-de-desenvolvimento)
4. [Instalar no servidor (VM Ubuntu)](#4-instalar-no-servidor-vm-ubuntu)
5. [Atualizar o sistema já no ar](#5-atualizar-o-sistema-já-no-ar)
6. [Carregar as pessoas reais](#6-carregar-as-pessoas-reais)
7. [Guia do usuário comum](#7-guia-do-usuário-comum)
8. [Guia do administrador](#8-guia-do-administrador)
9. [Guia do gestor de setor](#9-guia-do-gestor-de-setor)
10. [Onde cada informação fica guardada](#10-onde-cada-informação-fica-guardada)
11. [Operação e manutenção](#11-operação-e-manutenção)
12. [Solução de problemas](#12-solução-de-problemas)
13. [Referência rápida da API](#13-referência-rápida-da-api)
14. [Limites conhecidos](#14-limites-conhecidos)

---

## 1. Visão geral

A intranet é **um único servidor Node/Express** que serve a interface web e a
API, com persistência em **um arquivo JSON** (`data/intranet.json`). Sem banco
externo, sem build, sem Docker: instalar o Node e subir o processo basta.

### Papéis

| Papel | Quem é | O que faz |
|---|---|---|
| **Público** | Qualquer pessoa na rede | Consulta tudo sem login: comunicados, ramais, aniversariantes, agenda, links |
| **Leitura** | Conta que só consulta | Igual ao público (reservado para usos futuros) |
| **Gestor** | Chefe de setor | Gerencia as **pessoas dos seus setores** e os **próprios comunicados** |
| **Admin** | Administrador | Tudo: pessoas, comunicados, tiles, setores, eventos, links, contas, auditoria |

### Dois conceitos que não se misturam

- **Pessoas** = o *diretório* de servidores (nome, setores, ramal, aniversário).
  Não fazem login; são dados exibidos.
- **Contas de acesso** = quem *entra e gerencia* o sistema (e-mail + senha + papel).

Uma pessoa do diretório **não** tem conta automaticamente, e criar uma conta
**não** mexe no diretório — são cadastros independentes.

### Secretarias e núcleos (multi-setor)

Setores existem em dois níveis: **secretarias** (SECOGE, SEPO, IGPE, GABINETE,
SEDRC, SEGPR, SEGES, CEDIDA) e **núcleos** dentro delas (NSI, GGADM, GFIN,
NGR-PS, FEM, ORCAMENTO…). Ambos são setores de verdade: dá para **filtrar e
buscar** por qualquer um.

Uma pessoa pode pertencer a **vários setores** ao mesmo tempo — o caso comum é
`SECOGE` + `NSI` (a secretaria maior e o núcleo em que trabalha). Ela aparece
nos dois filtros e exibe uma etiqueta para cada setor.

### Tudo é em tempo real

Qualquer edição feita pela tela (comunicado, pessoa, tile, setor, evento,
conta) **vale imediatamente** — não é preciso reiniciar o serviço. As duas
únicas exceções estão em [§11](#11-operação-e-manutenção).

---

## 2. O repositório

```
https://github.com/Monkius-Maximus/intranetV3
branch de produção: main
```

> **Produção = `main`.** Toda melhoria entra no `main` (por pull request) e o
> servidor só faz `git pull` dele. Os branches `claude/...` são de trabalho:
> o que estiver só neles **não chega** ao servidor — foi por isso que a
> exportação de pessoas "não subiu" (ficou num branch que nunca foi juntado ao
> que a VM puxava). Ver §5 para a troca única da VM para o `main`.

> Confira sempre em qual branch está: `git branch --show-current`.
> A raiz do projeto tem `package.json`, `src/`, `public/`, `deploy/` — se não
> tiver, você está na pasta errada ou noutro branch.

### Estrutura

```
src/          backend TypeScript (domínio, dados, rotas HTTP)
public/       frontend (HTML/CSS/JS puro — servido pelo Express)
scripts/      importadores (XLSX/CSV/SQL), backup, doctor
deploy/       instalar.sh (VM Ubuntu) e intranet.service (systemd)
data/         banco JSON, segredo JWT, uploads — NUNCA vai para o git (LGPD)
```

### Comandos

| Comando | O que faz |
|---|---|
| `npm install` | instala as dependências |
| `npm start` | sobe o servidor (porta 3000) |
| `npm run dev` | sobe com recarga automática ao editar o código |
| `npm test` | testes da API (vitest) |
| `npm run typecheck` | checagem de tipos |
| `npm run doctor` | diagnóstico do ambiente (Node, plataforma, `data/` gravável) |
| `npm run importar-aniversariantes -- arq.xlsx` | carga do XLSX do Seplagnet |
| `npm run importar-csv -- arq.csv` | carga por CSV (plano B universal) |
| `npm run importar-funcionarios -- arq.sql` | carga a partir de `INSERT INTO employees` |
| `npm run backup` | copia o banco para `backups/` |

### Regra de ouro (LGPD)

**`data/` nunca vai para o git.** Isso significa que um clone novo sempre nasce
**vazio** — as pessoas reais entram pela importação na máquina de destino, ou
copiando o `data/` junto. Planilhas com dados reais (`*.xlsx`) também são
ignoradas pelo git. **CSV com dados reais não é ignorado por padrão**: guarde-o
fora da pasta do projeto (ex.: `/tmp`) ou acrescente o nome ao `.gitignore`.

---

## 3. Rodar em modo de desenvolvimento

Para testar no seu notebook (Windows, WSL ou Linux):

```bash
git clone https://github.com/Monkius-Maximus/intranetV3.git intranet
cd intranet
git checkout main
npm install
ADMIN_EMAIL=admin@seplag.local ADMIN_PASSWORD='umaSenhaForte' npm start
```

Abra `http://localhost:3000`. O boot imprime também a URL de rede
(`http://<seu-IP>:3000`) para testar de outro dispositivo.

> O banco local nasce **vazio**. Para ver a intranet povoada, importe antes de
> subir (`npm run importar-csv -- pessoas.csv`) e só então `npm start`.

> **Windows:** rode no PowerShell/CMD (não no WSL) se quiser que outros
> dispositivos da rede acessem — e defina as variáveis com
> `set ADMIN_PASSWORD=...` antes do `npm start`, ou apenas rode `npm start`
> e anote a senha gerada impressa uma única vez no console.

### Variáveis de ambiente (todas opcionais)

| Variável | Padrão | Função |
|---|---|---|
| `PORT` | `3000` | porta HTTP |
| `HOST` | `0.0.0.0` | interface de rede (todas) |
| `ADMIN_EMAIL` | `admin@intranet.local` | e-mail do 1º admin |
| `ADMIN_PASSWORD` | *(gerada e impressa)* | senha do 1º admin |
| `JWT_SECRET` | *(gerado em `data/jwt-secret.key`)* | segredo dos tokens |
| `INTRANET_DATA` | `./data` | diretório de dados |
| `INTRANET_FUSO` | `America/Recife` | fuso das reservas de sala (agendas `.ics` importadas são convertidas para ele) |

O primeiro admin só é criado **quando não existe nenhuma conta** — depois
disso, contas são geridas pela tela e essas variáveis não têm mais efeito.

---

## 4. Instalar no servidor (VM Ubuntu)

### Caminho recomendado: o instalador

Na VM (com internet), como usuário com sudo:

```bash
git clone https://github.com/Monkius-Maximus/intranetV3.git intranet
cd intranet
git checkout main
sudo bash deploy/instalar.sh              # porta 80
# ou: sudo PORTA=3000 bash deploy/instalar.sh
```

O instalador faz tudo: Node 22 (se faltar), usuário de serviço `intranet`,
app em `/opt/intranet`, pergunta e-mail/senha do 1º admin, serviço systemd
(reinicia sozinho e volta após reboot) e backup diário automático (guarda 30).

Ao final ele imprime a URL para os demais PCs. Confira com:

```bash
curl http://localhost/api/health
# → {"status":"ok","pessoas":N,"contas":N,"gravavel":true}
```

> **O app roda de `/opt/intranet`, não da pasta do clone.** O clone serve para
> buscar o código novo; o instalador copia para `/opt/intranet` e é de lá que o
> serviço sobe. Os dados ficam em `/opt/intranet/data/`.

### Comandos úteis do serviço

```bash
sudo systemctl status intranet     # está no ar?
sudo systemctl restart intranet    # reiniciar
journalctl -u intranet -f          # acompanhar os logs
```

### Sem internet na VM? Firewall? Outros PCs não acessam?

Ver **DEPLOY.md**: §2 (pacote offline a partir do WSL), §3 (checklist de rede
em 7 passos — o guia definitivo para "ninguém consegue acessar").

### Acesso por nome (DNS)

Se o TI apontar um nome (ex.: `intranet.seplag.local`) para o IP da VM, nada
muda no sistema: é o DNS que traduz nome → IP. Mantenha o **IP fixo** e a
**porta** estável, e o nome continua valendo — inclusive após atualizações.

---

## 5. Atualizar o sistema já no ar

Atualizar **não apaga nada**: o `git pull` cuida dos arquivos do clone e o
instalador copia por cima de `/opt/intranet` **preservando o `data/`**
(pessoas, comunicados, uploads). Não exclua pastas manualmente.

```bash
cd ~/intranet                 # a pasta do clone
git branch --show-current     # tem que dizer "main" (senão, veja a troca abaixo)
git pull                      # traz o código novo do branch ATUAL — só dele
sudo bash deploy/instalar.sh  # copia, atualiza dependências e REINICIA o serviço
```

### Troca única: VM que ainda está num branch `claude/...`

A VM instalada em julho seguia `claude/redesign-ui-intranet`. Para passar a
seguir o `main` (uma vez só — depois é o `git pull` de sempre), são três
passos: **guardar uma cópia**, **trocar**, **conferir**.

**1. Guardar uma cópia de tudo** (pessoas, setores, comunicados, anexos, tiles,
links, eventos, contas e senhas — tudo mora em `/opt/intranet/data/`):

```bash
curl -s http://localhost/api/health          # anote: "pessoas":381 etc.
sudo tar -czf ~/intranet-antes-do-main-$(date +%F).tar.gz -C /opt/intranet data
ls -lh ~/intranet-antes-do-main-*.tar.gz     # o arquivo existe e não está vazio
```

Leve uma cópia **para fora da VM** — do seu PC (PowerShell ou terminal):

```bash
scp usuario@IP-DA-VM:~/intranet-antes-do-main-*.tar.gz .
```

> O arquivo tem dados pessoais de todo o quadro (LGPD): pasta da rede interna
> ou pendrive, **não** e-mail nem nuvem pessoal. O backup diário automático
> (`/opt/intranet/backups/`) também existe, mas guarda só o `intranet.json` —
> esta cópia leva junto os anexos e o segredo dos logins.

**2. Trocar:**

```bash
cd ~/intranet
git fetch origin
git checkout main
git pull
sudo bash deploy/instalar.sh
```

O instalador **não toca** em `/opt/intranet/data/`: nada é apagado nem
recriado, e o formato do banco de julho é adaptado sozinho no boot (ex.: quem
estava em `SECOGE/NSI` passa a aparecer também no filtro do núcleo NSI). Os
tiles, links, setores, pessoas e o comunicado de boas-vindas continuam como
estão.

**3. Conferir:** `curl -s http://localhost/api/health` deve repetir as contagens
anotadas; abra a intranet e veja Ramais, Aniversariantes e o Início.

**Se algo der errado — voltar exatamente para como estava:**

```bash
cd ~/intranet
git checkout claude/redesign-ui-intranet
sudo bash deploy/instalar.sh                          # código de antes
sudo systemctl stop intranet                          # parado, para não regravar por cima
sudo mv /opt/intranet/data /opt/intranet/data-depois  # guarda o que estava (não apaga)
sudo tar -xzf ~/intranet-antes-do-main-AAAA-MM-DD.tar.gz -C /opt/intranet
sudo chown -R intranet:intranet /opt/intranet/data
sudo systemctl start intranet
```

Conferir depois:

```bash
curl http://localhost/api/health     # "pessoas" deve continuar com a contagem certa
```

Trocar de branch (ex.: testar um branch de features antes do merge):

```bash
git fetch origin
git checkout <nome-do-branch>
git pull
sudo bash deploy/instalar.sh
```

Notas:

- O serviço fica fora do ar por **~2–3 segundos** durante o reinício.
- **Backup antes (opcional, recomendado):**
  `sudo cp /opt/intranet/data/intranet.json ~/backup-$(date +%F).json`
- **Não é preciso reimportar o CSV**: os dados já estão no `data/`, e migrações
  de formato (como a que passou a reconhecer núcleos) rodam sozinhas no boot.

---

## 6. Carregar as pessoas reais

> ⚠️ **Sempre com o serviço parado** — o servidor mantém o estado em memória e
> sobrescreveria a importação na próxima gravação.

### Na VM (app instalado pelo instalador)

```bash
sudo systemctl stop intranet
sudo -u intranet env INTRANET_DATA=/opt/intranet/data \
  npm --prefix /opt/intranet run importar-csv -- /tmp/pessoas.csv
sudo systemctl start intranet
curl http://localhost/api/health     # confira a contagem de pessoas
```

> Coloque o arquivo em **`/tmp`**: a importação roda como o usuário de serviço
> `intranet`, que não lê dentro do seu `/home`. Apague depois (`rm /tmp/…`) —
> é dado pessoal.

### Fonte A — XLSX do Seplagnet (rota aniversariantes2)

Formato: blocos "Aniversariantes do mês de \<Mês\>" com linhas `dia | nome |
setor`. Grafias de setor divergentes são normalizadas automaticamente
(CEDIDO→CEDIDA, GABINTE→GABINETE, `\`→`/`). E-mail e ramal não existem nessa
fonte — completa-se depois pela tela.

### Fonte B — CSV (plano B, funciona com qualquer planilha)

Se o XLSX não for reconhecido (o importador mostra o que encontrou e o motivo),
abra a planilha no Excel e salve como CSV com o cabeçalho:

```
nome;setor;dia;mes            (opcionais, em qualquer ordem: email;ramal;cargo)
```

```bash
npm run importar-csv -- pessoas.csv
```

### Núcleos entram sozinhos

Quando o setor vem no formato `SECOGE/NSI`, a importação **cria o núcleo NSI
como setor de verdade** (pendurado em SECOGE) e marca a pessoa com **os dois
setores**. Não é preciso cadastrar núcleos à mão.

### Reimportar é seguro

A importação **mescla**: atualiza o núcleo de dados (nome, setores,
aniversário), cria os novos e **preserva** o que o admin preencheu pela tela
(e-mail, ramal, cargo, setores adicionais). Pessoas que não estão no arquivo
são mantidas.

---

## 7. Guia do usuário comum

Nenhum login é necessário. Basta abrir a URL da intranet.

### Início

- **Acesso rápido** — tiles coloridos que abrem os sistemas (Ponto, SEI!, …).
- **Comunicados** — os mais recentes; clique em "Ver todos" para a lista completa.
- **Agenda** — próximos eventos, aniversariantes do mês e links úteis.

### Comunicados

Lista completa, do mais recente ao mais antigo; fixados vêm primeiro. A cor da
borda indica a categoria (Geral, TI, RH, Urgente). **Imagens anexadas
aparecem no próprio comunicado** (clique para ver em tamanho real); os demais
anexos viram chips — clique para baixar.

### Salas de reunião

O quadro do dia: uma coluna por sala, **verde = livre**, **cinza = reservado**
(com horário, título, "para quem é" e responsável), e uma linha vermelha
marcando a hora atual. **Salas virtuais** (Meet, Teams…) têm a coluna azul e a
etiqueta *virtual*; eventos ao mesmo tempo aparecem lado a lado. O ícone azul
num evento **abre a reunião online**. "Dia anterior" / "Próximo dia" navegam;
ao lado ficam os **próximos eventos** de todas as salas, com "Entrar na
reunião" quando houver link. Um ícone de calendário no horário indica evento
que se repete. A tela se atualiza sozinha a cada 30 segundos — serve de painel
numa TV da recepção.

> O "para quem é" **informa**, não tranca: qualquer pessoa que abre a intranet
> vê o evento e o link. Quem entra na reunião é decidido no próprio Meet (o
> organizador admite os participantes ou restringe à organização).

### Ramais

O diretório de servidores: busque por **nome, ramal, e-mail ou setor** (a busca
ignora acentos) ou filtre pelo setor — o filtro lista secretarias e seus
núcleos (ex.: `SECOGE / NSI`). Quem pertence a mais de um setor exibe **uma
etiqueta para cada um**. A busca do topo da tela também leva aqui.

### Aniversariantes

O mês completo (dia, nome, setor), com destaque de **HOJE 🎂** e navegação
entre meses — igual ao Seplagnet antigo, só que sempre atualizado.

---

## 8. Guia do administrador

### Entrar e sair

Clique em **"Entrar (admin)"** (topo) ou **"Entrar como admin"** (rodapé da
barra lateral). Após o login, o menu ganha o grupo **Administração**. O ícone
de porta no rodapé sai da conta.

- **Trocar a própria senha:** ícone de **chave** 🔑 no rodapé da barra lateral.
- **Errou a senha 5 vezes?** O login bloqueia por 15 minutos (proteção contra
  força bruta).

### Pessoas (diretório)

- **Nova pessoa** abre o painel lateral: nome, cargo, **setor principal**,
  **outros setores**, ramal, e-mail, aniversário e situação (Ativo /
  Ex-servidor — ex-servidores saem do diretório ativo, mas ficam no histórico).
- **Setor principal** é o que comanda o agrupamento (aniversariantes, relatórios).
  **Outros setores** é uma lista de marcação múltipla (segure Ctrl/Cmd) — é
  onde se marca o núcleo, ex.: principal `SECOGE` + outro `NSI`.
- **Editar/Excluir** pelos ícones de cada linha (excluir pede confirmação).
- **Excel** / **CSV**: baixam o diretório como planilha. Ambos respeitam a
  **busca e o filtro** aplicados na tela — filtre por um setor e exporte só ele.
  O `.xlsx` sai formatado, para ler; o `.csv` sai cru, para conferir e cruzar
  com outra base (ver *Extração da base* abaixo).

### Setores (botão "Setores" na tela Pessoas)

Cada linha tem três ações: **lápis** (editar), **pessoas** (mover/mesclar) e
**lixeira** (excluir).

- **Criar**: informe a **sigla**; o nome é **opcional**. Deixando o nome em
  branco, o sistema trabalha só com a sigla (aparece "só sigla" na lista).
- **Núcleo dentro de uma secretaria**: escreva `MÃE/SIGLA` no campo da sigla —
  ex.: `SECOGE/NSI` cria o núcleo **NSI** dentro do **SECOGE**. Ao editar, o
  campo mostra o caminho; apagar a parte `SECOGE/` transforma o núcleo em setor
  de topo. A mãe precisa existir antes, e uma mãe com núcleos não pode ser
  excluída. A sigla continua **única no sistema todo** (não dá para ter dois
  `NSI` em secretarias diferentes). Pessoas com mais de um setor/cargo seguem
  marcadas em **Outros setores**, como antes.
- **Renomear a sigla atualiza automaticamente todas as pessoas do setor** — é a
  forma correta de reorganizar mantendo o pessoal.
- **Mover/mesclar** (ícone de pessoas): manda **todas** as pessoas do setor para
  outro de uma vez e, opcionalmente, **exclui o setor de origem** ao final.
  Use quando dois setores viram um só.
- **Excluir** é bloqueado enquanto houver pessoas no setor — mova-as antes
  (pelo botão acima).

### Comunicados (Gerenciar comunicados)

- **Novo comunicado**: título (obrigatório), conteúdo (**opcional** — um
  comunicado pode ser só título + cartaz), **categoria** (define a cor do card),
  **Fixar no topo** (vem desligado — fixe só o que precisa ficar em destaque) e
  **anexos** ("Adicionar arquivo": PDF, Office, imagens ou ZIP, até 10 MB
  cada). Imagens (PNG, JPG, GIF) aparecem no comunicado.
- **Data de publicação**: *Imediata* publica ao clicar; *Agendar* pede data e
  hora — até lá o comunicado só aparece em **Gerenciar comunicados**, com a
  etiqueta *AGENDADO · dd/mm às hh:mm*, e na hora marcada passa a aparecer para
  todos sozinho (não precisa de ninguém logado nem de reiniciar nada). Para
  antecipar, edite e escolha *Imediata*; para adiar, mude a data.
- **Barra do editor**: negrito, itálico, lista, lista numerada e link escrevem
  uma marcação simples no texto — `**negrito**`, `*itálico*`, linhas começando
  com `- ` ou `1. `, `[texto](https://endereço)` — que vira formatação ao
  publicar. O botão de **imagem** escolhe uma imagem e a anexa.
- **Editar** preserva o comunicado (mesma data); dá para remover anexos
  existentes e juntar novos. **Excluir** apaga também os arquivos anexados.

### Salas de reunião (admin e gestor)

- **Reserve uma sala** (ou clique num horário livre da coluna da sala): título,
  sala, data, início, fim, **repetir**, **link da reunião**, **para quem é** e
  responsável.
  - **Sala física**: evento que se sobrepõe a outro da mesma sala é
    **recusado** e a mensagem diz quem ocupa o horário (encostar — uma termina
    10:00, outra começa 10:00 — pode). O link é opcional (reunião híbrida).
  - **Sala virtual**: o link é **obrigatório** e não há conflito de horário —
    cada evento é uma reunião própria.
  - **Repetir**: todo dia útil (seg a sex), toda semana, a cada 2 semanas ou
    todo mês (mesmo dia; meses sem esse dia — ex.: 31 — são pulados), **até**
    uma data (no máximo 260 ocorrências). As datas que **conflitam** com outro
    evento ficam de fora e a tela lista quais — as demais são criadas.
- Clique num evento para **editar** (título, sala, data, horário, link, para
  quem é, responsável) ou **cancelar**. Num evento que se repete, escolha
  **só este** (pode mudar até a data) ou **este e os seguintes** (as datas
  passadas ficam como histórico; a data de cada ocorrência se mantém). Editar
  "este e os seguintes" é tudo ou nada: se uma das datas fosse conflitar, nada
  muda e a mensagem diz qual.
- O gestor mexe nos próprios eventos; o admin, em todos.
- **Tile para o quadro**: no Início, edite o tile "Agenda das Salas de Reunião"
  e troque a URL antiga por `#salas` — ele passa a abrir este quadro.
- **Gerenciar salas** (só admin): criar, **renomear** (nomes livres: "Sala
  101", "Auditório"…), marcar como **virtual** e excluir salas (excluir leva
  junto os eventos dela). O ícone de **clipe** em cada sala **importa uma
  agenda `.ics`** — no Google Agenda (no computador): menu da agenda da sala →
  *Configurações e compartilhamento* → *Exportar agenda* baixa o `.ics` (já pela
  tela *Importar e exportar* vem um .zip com um `.ics` por agenda). Cada evento vira uma
  reserva daquela sala; o link do Google Meet do evento vem junto;
  reimportar o mesmo arquivo **não duplica**. Ficam de fora, e o resumo diz
  quantos e por quê: eventos **recorrentes do Google** (ainda não lidos do
  `.ics` — recrie-os aqui com "Repetir"), já passados, cancelados, de vários
  dias e os que **conflitam** com um evento existente (esses são listados
  pelo nome).

### Início (modo admin)

- **Tiles**: passe o mouse → **lápis** edita (rótulo, URL, ícone, cor, com
  prévia ao vivo), **setas** reordenam; o tile **"+ Adicionar"** cria. URLs:
  `https://…` abre o sistema em nova aba; `#ramais` ou `#aniversariantes`
  navega dentro da intranet.
- **Próximos eventos**: **+** cria (título, data, hora, local); editar/excluir
  aparecem ao passar o mouse na linha.
- **Links úteis**: adicione/remova itens e grupos pelo próprio card.

### Contas de acesso

- **Nova conta**: nome, e-mail, papel (**Admin / Gestor / Leitura**) e senha
  inicial. Para **Gestor**, marque os **setores** que ele administra.
- **"Trocar senha no 1º acesso"** (ligado por padrão): a pessoa é obrigada a
  definir a própria senha ao entrar — até lá, não consegue editar nada.
- **Editar**: papel, setores, **Conta ativa** (desativada não loga) e
  **Redefinir senha** (a pessoa troca no próximo login).
- Proteções automáticas: e-mail duplicado é recusado; **sempre resta ao menos
  uma conta admin ativa** (o sistema impede rebaixar/desativar/excluir a
  última); ninguém exclui a própria conta.

### Auditoria

**Administração → Auditoria**: quem entrou e quem criou/editou/excluiu o quê
(pessoas, comunicados, anexos, setores, tiles, eventos, contas, senhas), com
data e hora. O sistema guarda as últimas 2.000 ações.

### Extração da base em CSV (auditoria fora da aplicação)

Na mesma tela **Administração → Auditoria**, o painel **Extração da base (CSV)**
baixa cada conjunto de dados como planilha. É a forma de conferir a base inteira
por fora — abrir no Excel, ordenar, cruzar com o RH, guardar como evidência.

| Botão | O que sai | Quem pode |
|---|---|---|
| Pessoas e ramais | quadro completo: setores, cargo, **ramal**, e-mail, aniversário, situação | qualquer conta |
| Setores | siglas, nomes, secretaria-mãe e **quantas pessoas** há em cada um | qualquer conta |
| Contas de acesso | quem tem login, papel e setores geridos (**nunca** senhas) | só admin |
| Trilha de auditoria | a tabela de ações **inteira**, não só as 200 da tela | só admin |
| Comunicados | título, categoria, autor, data, anexos e texto | qualquer conta |
| Agenda | eventos cadastrados | qualquer conta |
| Links e menus | a navegação do portal, um link por linha | qualquer conta |

**Abre limpo no Excel**: o arquivo sai em UTF-8 **com BOM** (acentos corretos) e
com **`;`** como separador — o que o Excel em português espera. Quem precisar de
vírgula acrescenta `?sep=,` na URL (ou `?sep=tab`).

**Cada download fica registrado na própria trilha de auditoria** ("exportou
base"), com quem baixou, quando e quantas linhas saíram. Uma cópia de dados
pessoais saiu do sistema; a auditoria precisa saber disso.

> **LGPD**: são despejos de dados pessoais. Guarde-os fora da pasta do projeto
> (o `.gitignore` **não** ignora `.csv`) e apague quando terminar a conferência.

---

## 9. Guia do gestor de setor

O gestor entra pelo mesmo login e vê o grupo **Gestão** no menu:

| Pode | Não pode |
|---|---|
| Cadastrar/editar/excluir **pessoas dos seus setores** | Mexer em pessoas de outros setores (nem movê-las para fora dos seus) |
| **Publicar comunicados** (com categoria e anexos) | Editar/excluir comunicados **de outros autores** |
| Editar/excluir **os próprios comunicados** | Tiles, setores, eventos, links, contas, auditoria |
| Exportar o diretório (`.xlsx`) | — |
| Criar eventos (com repetição, link e "para quem é"); editar/cancelar **os próprios** | Criar/excluir salas, importar agenda `.ics` |
| Trocar a própria senha | — |

Numa pessoa com vários setores, **basta o gestor administrar um deles** para
poder editá-la. Na tela Pessoas, as linhas fora do escopo aparecem sem botões
de ação; no formulário, só os setores dele estão disponíveis. As regras também
são aplicadas no servidor — não são só visuais.

---

## 10. Onde cada informação fica guardada

**Tudo o que os CRUDs editam vive em um único arquivo**: `data/intranet.json`
(na VM: `/opt/intranet/data/intranet.json`). É a **fonte única** — a API lê e
escreve nele, e a tela só exibe o que a API devolve.

| O que você edita | Tela / rota | Chave no `intranet.json` |
|---|---|---|
| Pessoas, ramais, aniversários | Ramais / Pessoas · `/api/pessoas` | `pessoas` |
| Setores (siglas e núcleos) | botão **Setores** · `/api/setores` | `departamentos` |
| Comunicados | Comunicados · `/api/avisos` | `avisos` |
| Links / menu de navegação | card **Links úteis** · `/api/navegacao` | `grupos` + `itens` |
| Tiles (atalhos do Início) | Início · `/api/tiles` | `tiles` |
| Eventos (agenda) | Início · `/api/eventos` | `eventos` |
| Salas de reunião | Salas de reunião · `/api/salas` | `salas` |
| Reservas de sala | Salas de reunião · `/api/reservas` | `reservas` |
| Contas de login | Contas de acesso · `/api/contas` | `usuarios` |
| Trilha de auditoria (só leitura) | Auditoria · `/api/auditoria` | `auditoria` |

Ainda dentro de `data/`, fora do JSON:

| Arquivo/pasta | Conteúdo |
|---|---|
| `data/uploads/` | os **arquivos anexados** aos comunicados (o texto fica no JSON) |
| `data/jwt-secret.key` | segredo que assina os logins — não apagar, não versionar |

E o que é **configuração** (não dado) fica fora:

| Local | Conteúdo |
|---|---|
| `/etc/intranet.env` | porta, host e credenciais do 1º admin (a senha vira hash em `usuarios`) |
| `/etc/systemd/system/intranet.service` | definição do serviço (systemd) |

> `seq`, dentro do JSON, são os contadores de id. Não edite à mão.

**Consequência prática:** *backup completo = `data/intranet.json` + `data/uploads/`.*

---

## 11. Operação e manutenção

### Quando (não) reiniciar

**Nunca é preciso reiniciar para conteúdo**: comunicados, pessoas, tiles,
setores, eventos, contas — tudo pela tela, efeito imediato. Se a tela parecer
desatualizada, um **F5** basta (ela relê da API). Reinicie apenas:

1. **Importação em lote** (`importar-*`): pare o serviço antes, suba depois.
2. **Atualização de código** ([§5](#5-atualizar-o-sistema-já-no-ar) — o
   instalador reinicia sozinho).

### Backup e restauração

Todo o estado são **dois itens** dentro de `data/`: o arquivo
`intranet.json` e a pasta `uploads/` (anexos). Na VM, o instalador já agenda
backup diário do banco em `/opt/intranet/backups/` (guarda os 30 últimos e
apaga os mais antigos sozinho — não cresce sem limite).

Restaurar = parar o serviço, devolver o arquivo para
`/opt/intranet/data/intranet.json`, subir. (O `data/jwt-secret.key` no backup
mantém os logins ativos válidos.)

### Monitoramento

- **`/api/health`** — o termômetro do sistema:
  `{"status":"ok","pessoas":N,"contas":N,"gravavel":true}`.
  `pessoas` diz qual banco o servidor está lendo; `gravavel:false` significa
  problema de disco/permissão (o boot também falha cedo nesses casos).
- **Logs**: `journalctl -u intranet -f` na VM.

### Requisitos de máquina

Qualquer PC funcional dos últimos ~10 anos: 1–2 núcleos, 1 GB de RAM no Linux
(4 GB se Windows), ~2 GB de disco, rede cabeada. O que importa é operacional:
máquina sempre ligada, IP fixo, porta liberada, disco local (nunca OneDrive) e
backup.

---

## 12. Solução de problemas

Primeiro passo, sempre: `npm run doctor` e `/api/health`.

| Sintoma | Causa provável | Solução |
|---|---|---|
| Sistema no ar, **sem nenhuma pessoa** | clone novo (`data/` não vai pro git) | importe **nesta máquina** ou copie `data/intranet.json`; confira `/api/health` |
| **Cadastro não salva** (erro 503) | `data/` sem escrita: permissão, antivírus, OneDrive | `npm run doctor`; veja `gravavel` no health; a mensagem de erro diz a causa |
| **Atualizei o código mas o site continua igual** | serviço não recarregou / cache do navegador | `sudo systemctl restart intranet` e **Ctrl+F5** no navegador |
| `npm install` falha com **EBADENGINE** | Node antigo (o projeto pede 18+; o instalador usa 22) | instale o Node 22 (ou rode `sudo bash deploy/instalar.sh`, que resolve) |
| **Outros PCs não acessam** | rede/firewall/WSL | DEPLOY.md §3 — checklist de 7 passos |
| Import XLSX "nenhum registro reconhecido" | formato diferente do esperado | o importador mostra o que viu; use o **plano B em CSV** |
| Importação roda mas **some depois** | serviço estava no ar durante a importação | pare o serviço, importe, suba ([§6](#6-carregar-as-pessoas-reais)) |
| `esbuild for another platform` | `node_modules` copiado entre SOs | apague `node_modules` e `npm install` na máquina de destino |
| **Login bloqueado** ("muitas tentativas") | 5 senhas erradas seguidas | aguarde 15 min (ou reinicie o serviço, que zera o contador) |
| Admin **esqueceu a senha** e há outro admin | — | o outro admin redefine em Contas de acesso |
| **Único** admin esqueceu a senha | — | pare o serviço; edite `data/intranet.json` deixando `"usuarios": []`; suba com `ADMIN_EMAIL`/`ADMIN_PASSWORD` definidos (na VM: `/etc/intranet.env`) — o admin é recriado; recrie as demais contas pela tela |
| Acentos virando símbolos estranhos na importação | arquivo UTF-16/BOM do Windows | nada a fazer — o importador detecta e converte sozinho |

Persistiu? Envie a saída completa do `npm run doctor` + o erro original.

---

## 13. Referência rápida da API

Leitura é pública; escrita exige token (`Authorization: Bearer …` obtido em
`/api/auth/login`). Papel mínimo indicado por coluna.

| Recurso | Público (GET) | Gestor | Admin |
|---|---|---|---|
| `/api/health` | estado + contagens | — | — |
| `/api/pessoas` | listar/buscar (`?busca=&setor=`) | CRUD nos seus setores | CRUD total |
| `/api/pessoas/export.xlsx` | — | baixar (exige login) | baixar |
| `/api/exportar` | — | catálogo dos conjuntos | idem, com os de admin |
| `/api/exportar/<conjunto>.csv` | — | pessoas, setores, avisos, eventos, links | + contas, auditoria |
| `/api/avisos` | listar | criar; editar/excluir os próprios | tudo |
| `/api/avisos/:id/anexos` | download público | nos próprios avisos | tudo |
| `/api/setores` | listar | — | CRUD (rename cascateia) |
| `/api/setores/:id/mover` | — | — | mover/mesclar pessoas |
| `/api/tiles` | listar + `/opcoes` | — | CRUD + reordenar |
| `/api/eventos` | listar | — | CRUD |
| `/api/salas` | listar | — | CRUD; `/:id/importar` (agenda `.ics`) |
| `/api/reservas` | listar (`?de=&ate=` AAAA-MM-DD) | criar (com `repetir`); editar/excluir as próprias (`?serie=1` = esta e as seguintes) | tudo |
| `/api/navegacao` | listar | — | CRUD grupos/itens |
| `/api/contas` | — | — | CRUD + redefinir senha |
| `/api/auditoria` | — | — | listar (`?limite=`) |
| `/api/auth` | `login` | `me`, `senha` (trocar a própria) | idem |

Tokens expiram em 8 horas. Validação retorna **422** com os campos; permissão
negada, **403**; conflito (e-mail/sigla duplicada, setor em uso, último admin),
**409**.

A extração aceita `?sep=,` (ou `tab`) para trocar o separador, e `?busca=&setor=`
em `pessoas.csv` — os mesmos filtros da tela. Um conjunto inexistente devolve
**404** com a lista dos que existem.

---

## 14. Limites conhecidos

- **Sem push em tempo real**: quem está com a página aberta vê novidades ao
  navegar/recarregar (normal para portal interno).
- **Sem notificação por e-mail** (depende de SMTP corporativo — futuro).
- **Formatação dos comunicados é leve**: negrito, itálico, listas e links. As
  imagens aparecem abaixo do texto (não no meio dele).
- **Agendado esconde da lista, não tranca o anexo**: até a hora marcada o
  comunicado não aparece para o público, mas quem tiver o endereço direto de um
  anexo consegue baixá-lo. Não agende algo que seja sigiloso.
- **Salas**: eventos recorrentes de um `.ics` ainda não são importados
  (aparecem no resumo como ignorados — recrie com "Repetir"); um evento ocupa
  um único dia; o "para quem é" informa mas não restringe quem vê o link.
- **Contas e pessoas não são vinculadas**: uma conta não "aponta" para o
  registro da pessoa no diretório (planejado para a integração futura).
- **Ícones**: a fonte embarcada é um *subconjunto* com os ícones usados. Um
  ícone novo só aparece se o subconjunto for regerado — senão o nome vaza como
  texto na tela.
- **Leitura é pública por design**: qualquer pessoa que alcance a porta na LAN
  vê o diretório. Exponha o serviço apenas na rede corporativa.
