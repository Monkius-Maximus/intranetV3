import { beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import type { Repositorio } from '../data/repositorio';

let app: Express;
let repo: Repositorio;
let mesclarPessoas: typeof import('../ingest').mesclarPessoas;

beforeAll(async () => {
  process.env.ADMIN_EMAIL = 'admin@test.local';
  process.env.ADMIN_PASSWORD = 'admin12345';
  process.env.JWT_SECRET = 'segredo-de-teste';
  const dir = mkdtempSync(join(tmpdir(), 'intranet-test-'));
  process.env.INTRANET_DATA = dir; // uploads de teste ficam no tmpdir, não no data/ real

  const { RepositorioJson } = await import('../data/repositorioJson');
  const { seed } = await import('../seed');
  const { criarApp } = await import('../http/app');
  ({ mesclarPessoas } = await import('../ingest'));

  repo = new RepositorioJson(join(dir, 'db.json'));
  await repo.iniciar();
  await seed(repo);
  app = criarApp(repo);
});

async function loginAdmin(): Promise<string> {
  const r = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', senha: 'admin12345' });
  expect(r.status).toBe(200);
  return r.body.token;
}

describe('Saúde e acesso', () => {
  it('health responde 200', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
  });

  it('leitura do diretório é pública (200 sem token)', async () => {
    const r = await request(app).get('/api/pessoas');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body)).toBe(true);
  });

  it('escrita exige admin (401 sem token)', async () => {
    const r = await request(app).post('/api/pessoas').send({ name: 'Sem Permissão' });
    expect(r.status).toBe(401);
  });

  it('login com senha errada é 401', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', senha: 'errada' });
    expect(r.status).toBe(401);
  });

  it('corpo JSON malformado retorna 400 (não 500)', async () => {
    const r = await request(app).post('/api/pessoas').set('Content-Type', 'application/json').send('{ruim');
    expect(r.status).toBe(400);
  });
});

describe('Pessoas', () => {
  it('seed criou os setores', async () => {
    const r = await request(app).get('/api/setores');
    expect(r.status).toBe(200);
    expect(r.body.length).toBe(9);
  });

  it('admin cria pessoa e a busca a encontra (acento-insensível)', async () => {
    const token = await loginAdmin();
    const criar = await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Fulano de Tál', departmentCode: 'SEPO' });
    expect(criar.status).toBe(201);
    expect(criar.body.status).toBe('ativo'); // default do modelo expandido
    expect(criar.body.competencias).toEqual([]);

    const lista = await request(app).get('/api/pessoas?busca=FULANO DE TAL').set('Authorization', `Bearer ${token}`);
    expect(lista.body).toHaveLength(1);
  });

  it('PUT parcial preserva os demais campos', async () => {
    const token = await loginAdmin();
    const criado = await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Beltrana Editável', phoneExtension: '1111', departmentCode: 'IGPE', departmentFull: 'IGPE/GESTAO' });
    const editado = await request(app)
      .put(`/api/pessoas/${criado.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneExtension: '2222' });
    expect(editado.status).toBe(200);
    expect(editado.body.phoneExtension).toBe('2222');
    expect(editado.body.name).toBe('Beltrana Editável');
    expect(editado.body.departmentFull).toBe('IGPE/GESTAO');
  });
});

describe('Ingestão multi-origem (merge preserva enriquecimento)', () => {
  it('reimportar atualiza o núcleo mas NÃO apaga e-mail/cargo preenchidos', async () => {
    const token = await loginAdmin();
    // 1ª importação (só núcleo)
    await mesclarPessoas(
      repo,
      [{ name: 'Zé Procedência', departmentCode: 'SEPO', departmentFull: 'SEPO', birthDay: 5, birthMonth: 5 }],
      'xlsx',
    );
    const achado = (await repo.pessoas.listar({ busca: 'Zé Procedência' }))[0];

    // admin enriquece
    await request(app)
      .put(`/api/pessoas/${achado.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'ze@seplag.pe.gov.br', cargo: 'Analista' });

    // reimportação: muda o setor (núcleo)
    await mesclarPessoas(
      repo,
      [{ name: 'Zé Procedência', departmentCode: 'IGPE', departmentFull: 'IGPE', birthDay: 5, birthMonth: 5 }],
      'xlsx',
    );

    const depois = await repo.pessoas.obter(achado.id);
    expect(depois?.departmentCode).toBe('IGPE'); // núcleo atualizado
    expect(depois?.email).toBe('ze@seplag.pe.gov.br'); // enriquecimento preservado
    expect(depois?.cargo).toBe('Analista');
  });
});

describe('Multi-setor (núcleos como setor de verdade)', () => {
  it('importar "SECOGE/NSI" cria o núcleo NSI (mãe SECOGE) e marca a pessoa com os dois setores', async () => {
    await mesclarPessoas(
      repo,
      [{ name: 'Diná do Núcleo', departmentCode: 'SECOGE', departmentFull: 'SECOGE/NSI', birthDay: 3, birthMonth: 3 }],
      'csv',
    );
    const p = (await repo.pessoas.listar({ busca: 'Diná do Núcleo' }))[0];
    expect(p.setores).toEqual(['SECOGE', 'NSI']); // principal + núcleo

    const setores = (await request(app).get('/api/setores')).body as { code: string; parent?: string | null }[];
    const nsi = setores.find((s) => s.code === 'NSI');
    expect(nsi?.parent).toBe('SECOGE'); // núcleo pendurado na secretaria-mãe
  });

  it('filtro e busca por núcleo encontram quem pertence a ele', async () => {
    const porFiltro = await request(app).get('/api/pessoas?setor=NSI');
    expect(porFiltro.body.some((p: { name: string }) => p.name === 'Diná do Núcleo')).toBe(true);
    const porBusca = await request(app).get('/api/pessoas?busca=NSI');
    expect(porBusca.body.some((p: { name: string }) => p.name === 'Diná do Núcleo')).toBe(true);
  });

  it('admin adiciona um segundo setor pela lista `setores`; a pessoa passa a aparecer nos dois filtros', async () => {
    const token = await loginAdmin();
    const criada = await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Multi Lotação', departmentCode: 'SEPO', setores: ['SEPO', 'IGPE'] });
    expect(criada.status).toBe(201);
    expect(criada.body.setores).toEqual(['SEPO', 'IGPE']); // principal em 1º, único

    const emSepo = await request(app).get('/api/pessoas?setor=SEPO');
    const emIgpe = await request(app).get('/api/pessoas?setor=IGPE');
    expect(emSepo.body.some((p: { name: string }) => p.name === 'Multi Lotação')).toBe(true);
    expect(emIgpe.body.some((p: { name: string }) => p.name === 'Multi Lotação')).toBe(true);
  });

  it('banco legado (sem setores[]) ganha os núcleos como setor só ao ser lido', async () => {
    const { writeFileSync } = await import('node:fs');
    const { RepositorioJson } = await import('../data/repositorioJson');
    const legadoDir = mkdtempSync(join(tmpdir(), 'legado-'));
    // Doc no formato ANTIGO: caminho SECOGE/NSI, sem setores[]; só a secretaria como departamento.
    writeFileSync(
      join(legadoDir, 'db.json'),
      JSON.stringify({
        pessoas: [
          {
            id: 1,
            name: 'Velho Registro',
            departmentCode: 'SECOGE',
            departmentFull: 'SECOGE/NSI',
            birthDay: 1,
            birthMonth: 1,
            email: null,
            phoneExtension: null,
            cargo: null,
            redes: {},
            competencias: [],
            atuacao: null,
            status: 'ativo',
            fonte: 'antigo',
          },
        ],
        departamentos: [{ id: 1, code: 'SECOGE', name: 'SECOGE' }],
        avisos: [],
        grupos: [],
        itens: [],
        usuarios: [],
        tiles: [],
        eventos: [],
        auditoria: [],
        seq: { pessoas: 1, departamentos: 1 },
      }),
    );
    const legado = new RepositorioJson(join(legadoDir, 'db.json'));
    await legado.iniciar();
    const p = (await legado.pessoas.todas())[0];
    expect(p.setores).toEqual(['SECOGE', 'NSI']); // derivado do caminho ao ler
    const nsi = (await legado.departamentos.listar()).find((d) => d.code === 'NSI');
    expect(nsi?.parent).toBe('SECOGE'); // núcleo criado no boot, pendurado na secretaria-mãe
  });
});

describe('Exportação do diretório em .xlsx', () => {
  it('sem token é 401 (é despejo de dados pessoais)', async () => {
    const r = await request(app).get('/api/pessoas/export.xlsx');
    expect(r.status).toBe(401);
  });

  it('com token devolve um .xlsx (assinatura ZIP "PK") e respeita o filtro de setor', async () => {
    const token = await loginAdmin();
    const r = await request(app)
      .get('/api/pessoas/export.xlsx?setor=SEPO')
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    const buf = r.body as Buffer;
    expect(buf[0]).toBe(0x50); // 'P'
    expect(buf[1]).toBe(0x4b); // 'K'  -> arquivo .xlsx (ZIP) válido
  });
});

describe('Extração da base em CSV', () => {
  // Lê a resposta como texto cru: o que importa aqui é o BOM, o separador e o
  // escape — coisas que um parse "esperto" esconderia.
  const baixar = (url: string, token?: string) => {
    const req = request(app).get(url);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req.buffer(true).parse((res, cb) => {
      let txt = '';
      res.on('data', (c: Buffer) => {
        txt += c.toString('utf8');
      });
      res.on('end', () => cb(null, txt));
    });
  };

  it('sem token é 401 (é despejo da base)', async () => {
    const r = await request(app).get('/api/exportar/pessoas.csv');
    expect(r.status).toBe(401);
  });

  it('o catálogo lista os conjuntos e some com os de admin para um gestor', async () => {
    const token = await loginAdmin();
    const comoAdmin = await request(app).get('/api/exportar').set('Authorization', `Bearer ${token}`);
    expect(comoAdmin.status).toBe(200);
    expect(comoAdmin.body.map((c: { nome: string }) => c.nome)).toContain('contas');

    await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Gestor CSV', email: 'gestor.csv@test.local', senha: 'gestor12345', role: 'gestor', setores: ['SEPO'], mustChangePassword: false });
    const login = await request(app).post('/api/auth/login').send({ email: 'gestor.csv@test.local', senha: 'gestor12345' });
    const comoGestor = await request(app).get('/api/exportar').set('Authorization', `Bearer ${login.body.token}`);
    const nomes = comoGestor.body.map((c: { nome: string }) => c.nome);
    expect(nomes).toContain('pessoas');
    expect(nomes).not.toContain('contas');
    expect(nomes).not.toContain('auditoria');

    // E o bloqueio é do servidor, não só da lista: baixar direto também nega.
    const direto = await request(app).get('/api/exportar/contas.csv').set('Authorization', `Bearer ${login.body.token}`);
    expect(direto.status).toBe(403);
  });

  it('pessoas.csv sai com BOM, cabeçalho e respeita o filtro de setor', async () => {
    const token = await loginAdmin();
    const r = await baixar('/api/exportar/pessoas.csv?setor=SEPO', token);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.headers['content-disposition']).toContain('pessoas-');

    const txt = r.body as unknown as string;
    expect(txt.charCodeAt(0)).toBe(0xfeff); // BOM: o Excel abre os acentos certos
    const linhas = txt.slice(1).trimEnd().split('\r\n');
    expect(linhas[0]).toBe(
      'ID;Nome;Setor principal;Todos os setores;Setor completo;Cargo;Ramal;E-mail;Dia nasc.;Mês nasc.;Status;Competências;Atuação início;Atuação fim;Origem do dado',
    );
    const doSetor = await request(app).get('/api/pessoas?setor=SEPO');
    expect(linhas.length - 1).toBe(doSetor.body.length);
  });

  it('escapa separador, aspas e quebras de linha, e neutraliza fórmula do Excel', async () => {
    const token = await loginAdmin();
    await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '=CMD("x"); Fulano', departmentCode: 'SEPO', cargo: 'Chefe; "o" chefe' });

    const txt = (await baixar('/api/exportar/pessoas.csv?busca=Fulano', token)).body as unknown as string;
    expect(txt).toContain(`"'=CMD(""x""); Fulano"`); // aspa simples: exibe, não executa
    expect(txt).toContain('"Chefe; ""o"" chefe"');
  });

  it('aceita vírgula como separador quando pedido', async () => {
    const token = await loginAdmin();
    const txt = (await baixar('/api/exportar/setores.csv?sep=,', token)).body as unknown as string;
    expect(txt.slice(1).split('\r\n')[0]).toBe('ID,Sigla,Nome,Descrição,Setor-mãe,Pessoas');
  });

  it('contas.csv nunca leva o hash da senha', async () => {
    const token = await loginAdmin();
    const txt = (await baixar('/api/exportar/contas.csv', token)).body as unknown as string;
    expect(txt).toContain('admin@test.local');
    expect(txt).not.toContain('$2'); // prefixo do bcrypt
  });

  it('a própria extração entra na trilha de auditoria', async () => {
    const token = await loginAdmin();
    await baixar('/api/exportar/eventos.csv', token);
    const trilha = await request(app).get('/api/auditoria?limite=5').set('Authorization', `Bearer ${token}`);
    expect(trilha.body[0]).toMatchObject({ acao: 'exportou', alvo: 'base' });
  });

  it('conjunto desconhecido é 404 com a lista do que existe', async () => {
    const token = await loginAdmin();
    const r = await request(app).get('/api/exportar/inexistente.csv').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(404);
    expect(r.body.disponiveis).toContain('pessoas');
  });
});

describe('Avisos', () => {
  it('admin cria, edita parcialmente (PUT) e o restante é preservado', async () => {
    const token = await loginAdmin();
    const criado = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Título original', body: 'Corpo original', pinned: true, categoria: 'ti' });
    expect(criado.status).toBe(201);
    expect(criado.body.categoria).toBe('ti');
    expect(criado.body.autor).toBe('Administrador'); // nome de quem publicou (do token)

    const editado = await request(app)
      .put(`/api/avisos/${criado.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Corpo revisado' });
    expect(editado.status).toBe(200);
    expect(editado.body.body).toBe('Corpo revisado');
    expect(editado.body.title).toBe('Título original'); // preservado
    expect(editado.body.pinned).toBe(true); // preservado
    expect(editado.body.categoria).toBe('ti'); // preservado
    expect(editado.body.id).toBe(criado.body.id); // mesmo registro
    expect(editado.body.createdAt).toBe(criado.body.createdAt);
  });

  it('categoria inválida é rejeitada; ausente assume "geral"', async () => {
    const token = await loginAdmin();
    const invalida = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'X', body: 'Y', categoria: 'inexistente' });
    expect(invalida.status).toBe(422); // validação Zod (ver http/util.ts)

    const semCategoria = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Sem categoria', body: 'corpo' });
    expect(semCategoria.status).toBe(201);
    expect(semCategoria.body.categoria).toBe('geral');
  });

  it('conteúdo é opcional: comunicado só com título (e imagem anexada) é aceito', async () => {
    const token = await loginAdmin();
    const r = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Confraternização de final de ano' });
    expect(r.status).toBe(201);
    expect(r.body.body).toBe('');
    const anexo = await request(app)
      .post(`/api/avisos/${r.body.id}/anexos`)
      .set('Authorization', `Bearer ${token}`)
      .attach('arquivo', Buffer.from([0xff, 0xd8, 0xff]), 'confra-2026.jpeg');
    expect(anexo.status).toBe(201);
    expect(anexo.body.anexos[0].nome).toBe('confra-2026.jpeg');
  });

  it('agendado: some do público até a hora, aparece para a gestão; tirar do agendamento publica', async () => {
    const token = await loginAdmin();
    const auth = { Authorization: `Bearer ${token}` };
    const amanha = new Date(Date.now() + 86400000).toISOString();
    const ag = await request(app).post('/api/avisos').set(auth).send({ title: 'Recesso (agendado)', publicarEm: amanha });
    expect(ag.status).toBe(201);
    expect(ag.body.publicarEm).toBe(amanha);
    const titulos = (r: { body: { title: string }[] }) => r.body.map((a) => a.title);

    expect(titulos(await request(app).get('/api/avisos'))).not.toContain('Recesso (agendado)');
    expect((await request(app).get('/api/avisos/todos')).status).toBe(401);
    expect(titulos(await request(app).get('/api/avisos/todos').set(auth))).toContain('Recesso (agendado)');

    const ontem = new Date(Date.now() - 86400000).toISOString();
    const passado = await request(app).post('/api/avisos').set(auth).send({ title: 'Data no passado', publicarEm: ontem });
    expect(passado.status).toBe(201);
    expect(titulos(await request(app).get('/api/avisos'))).toContain('Data no passado'); // passou = publicado

    const formatoRuim = await request(app).post('/api/avisos').set(auth).send({ title: 'X', publicarEm: '05/12/2030 08:00' });
    expect(formatoRuim.status).toBe(422);

    await request(app).put(`/api/avisos/${ag.body.id}`).set(auth).send({ publicarEm: new Date().toISOString() });
    expect(titulos(await request(app).get('/api/avisos'))).toContain('Recesso (agendado)');

    const trilha = (await request(app).get('/api/auditoria').set(auth)).body;
    expect(trilha.some((r: { acao: string; detalhe: string }) => r.acao === 'agendou' && r.detalhe.startsWith('Recesso'))).toBe(true);
  });

  it('comunicado gravado antes do agendamento (sem publicarEm) continua publicado', async () => {
    const { writeFileSync } = await import('node:fs');
    const { RepositorioJson } = await import('../data/repositorioJson');
    const dir = mkdtempSync(join(tmpdir(), 'legado-aviso-'));
    const antigo = { id: 1, title: 'Bem vindos à nova Intranet da Seplag!', body: 'Bom dia', pinned: true, categoria: 'geral', autor: 'Administrador', anexos: [], createdBy: 1, createdAt: '2026-07-20T12:00:00.000Z' };
    writeFileSync(join(dir, 'db.json'), JSON.stringify({ pessoas: [], departamentos: [], avisos: [antigo], grupos: [], itens: [], usuarios: [], seq: { avisos: 1 } }));
    const legado = new RepositorioJson(join(dir, 'db.json'));
    await legado.iniciar();
    const { publicado } = await import('../domain/aviso');
    const [a] = await legado.avisos.listar();
    expect(a.publicarEm).toBeNull();
    expect(publicado(a, Date.now())).toBe(true);
    expect(await legado.salas.listar()).toEqual([]); // coleções novas nascem vazias
  });

  it('PUT sem token é 401; id inexistente é 404', async () => {
    const semToken = await request(app).put('/api/avisos/1').send({ title: 'X' });
    expect(semToken.status).toBe(401);
    const token = await loginAdmin();
    const naoExiste = await request(app)
      .put('/api/avisos/99999')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'X' });
    expect(naoExiste.status).toBe(404);
  });
});

describe('Navegação dirigida por banco', () => {
  it('árvore pública traz os grupos do seed', async () => {
    const r = await request(app).get('/api/navegacao');
    expect(r.status).toBe(200);
    expect(r.body.map((g: { nome: string }) => g.nome)).toContain('Sistemas');
  });

  it('admin cria grupo e item; aparecem na árvore', async () => {
    const token = await loginAdmin();
    const g = await request(app)
      .post('/api/navegacao/grupos')
      .set('Authorization', `Bearer ${token}`)
      .send({ nome: 'Grupo Teste', destaque: true });
    expect(g.status).toBe(201);
    const item = await request(app)
      .post('/api/navegacao/itens')
      .set('Authorization', `Bearer ${token}`)
      .send({ grupoId: g.body.id, label: 'Item X', url: 'https://exemplo.gov.br' });
    expect(item.status).toBe(201);

    const arvore = await request(app).get('/api/navegacao');
    const grupo = arvore.body.find((x: { id: number }) => x.id === g.body.id);
    expect(grupo.itens).toHaveLength(1);
  });

  it('criar grupo sem token é 401', async () => {
    const r = await request(app).post('/api/navegacao/grupos').send({ nome: 'X' });
    expect(r.status).toBe(401);
  });
});

describe('Tiles dirigidos por banco', () => {
  it('seed criou os 6 tiles; leitura é pública', async () => {
    const r = await request(app).get('/api/tiles');
    expect(r.status).toBe(200);
    expect(r.body.length).toBe(6);
    expect(r.body[0].ordem).toBe(1);
  });

  it('admin cria, edita, reordena e exclui; URL inválida é 422', async () => {
    const token = await loginAdmin();
    const criado = await request(app)
      .post('/api/tiles')
      .set('Authorization', `Bearer ${token}`)
      .send({ label: 'Biblioteca', icon: 'local_library', cor: '#103a6b', url: 'https://biblioteca.pe.gov.br' });
    expect(criado.status).toBe(201);

    const interno = await request(app)
      .put(`/api/tiles/${criado.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ url: '#aniversariantes' });
    expect(interno.status).toBe(200);
    expect(interno.body.url).toBe('#aniversariantes');

    const invalida = await request(app)
      .post('/api/tiles')
      .set('Authorization', `Bearer ${token}`)
      .send({ label: 'X', icon: 'badge', cor: '#1e73be', url: 'javascript:alert(1)' });
    expect(invalida.status).toBe(422);

    const lista = (await request(app).get('/api/tiles')).body;
    const ids = lista.map((t: { id: number }) => t.id).reverse();
    await request(app).put('/api/tiles/ordem').set('Authorization', `Bearer ${token}`).send({ ids });
    const depois = (await request(app).get('/api/tiles')).body;
    expect(depois[0].id).toBe(ids[0]);

    const del = await request(app).delete(`/api/tiles/${criado.body.id}`).set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);
  });
});

describe('Setores editáveis', () => {
  it('renomear a sigla cascateia para as pessoas do setor', async () => {
    const token = await loginAdmin();
    const criado = await request(app)
      .post('/api/setores')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'nucleo-x', name: 'Núcleo Experimental' });
    expect(criado.status).toBe(201);
    expect(criado.body.code).toBe('NUCLEO-X'); // sigla normalizada p/ caixa alta

    const pessoa = await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Pessoa do Núcleo', departmentCode: 'NUCLEO-X', departmentFull: 'NUCLEO-X/EQUIPE' });

    const renome = await request(app)
      .put(`/api/setores/${criado.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'NEX' });
    expect(renome.status).toBe(200);

    const depois = await request(app).get(`/api/pessoas/${pessoa.body.id}`);
    expect(depois.body.departmentCode).toBe('NEX'); // cascata
    expect(depois.body.departmentFull).toBe('NEX/EQUIPE');
  });

  it('não exclui setor em uso (409); exclui quando vazio', async () => {
    const token = await loginAdmin();
    const setores = (await request(app).get('/api/setores')).body;
    const nex = setores.find((s: { code: string }) => s.code === 'NEX');
    const emUso = await request(app).delete(`/api/setores/${nex.id}`).set('Authorization', `Bearer ${token}`);
    expect(emUso.status).toBe(409);

    const vazio = await request(app)
      .post('/api/setores')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'TEMP', name: 'Temporário' });
    const del = await request(app).delete(`/api/setores/${vazio.body.id}`).set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);
  });

  it('sigla duplicada é 409; escrita sem token é 401', async () => {
    const token = await loginAdmin();
    const dup = await request(app)
      .post('/api/setores')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'SEPO', name: 'Duplicado' });
    expect(dup.status).toBe(409);
    expect((await request(app).post('/api/setores').send({ code: 'X2', name: 'X' })).status).toBe(401);
  });

  it('cria setor só com a sigla (sem nome) — o nome assume a própria sigla', async () => {
    const token = await loginAdmin();
    const r = await request(app).post('/api/setores').set('Authorization', `Bearer ${token}`).send({ code: 'SOSIGLA' });
    expect(r.status).toBe(201);
    expect(r.body.name).toBe('SOSIGLA'); // sem nome -> vira a sigla
  });

  it('editar apagando o nome (name vazio) NÃO é no-op: o nome vira a sigla', async () => {
    const token = await loginAdmin();
    const criado = await request(app)
      .post('/api/setores')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'COMNOME', name: 'Setor Com Nome Longo' });
    expect(criado.body.name).toBe('Setor Com Nome Longo');
    const editado = await request(app)
      .put(`/api/setores/${criado.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'COMNOME', name: '' }); // apaga o nome — quer só a sigla
    expect(editado.status).toBe(200);
    expect(editado.body.name).toBe('COMNOME'); // caiu para a sigla, não ficou o nome antigo
  });

  it('mover/mesclar: manda as pessoas de um setor para outro e pode excluir a origem', async () => {
    const token = await loginAdmin();
    await request(app).post('/api/setores').set('Authorization', `Bearer ${token}`).send({ code: 'ORIG' });
    await request(app).post('/api/setores').set('Authorization', `Bearer ${token}`).send({ code: 'DEST' });
    await request(app)
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Pessoa Móvel', departmentCode: 'ORIG', setores: ['ORIG'] });

    const orig = (await request(app).get('/api/setores')).body.find((s: { code: string }) => s.code === 'ORIG');
    const mov = await request(app)
      .post(`/api/setores/${orig.id}/mover`)
      .set('Authorization', `Bearer ${token}`)
      .send({ destino: 'DEST', excluirOrigem: true });
    expect(mov.status).toBe(200);
    expect(mov.body.movidas).toBe(1);
    expect(mov.body.excluido).toBe(true);

    const emDest = (await request(app).get('/api/pessoas?setor=DEST')).body;
    expect(emDest.some((p: { name: string }) => p.name === 'Pessoa Móvel')).toBe(true); // pessoa migrou
    const setores = (await request(app).get('/api/setores')).body;
    expect(setores.some((s: { code: string }) => s.code === 'ORIG')).toBe(false); // origem excluída
  });

  it('núcleo dentro de setor-mãe (SECOGE/NSI): mãe precisa existir, sem ciclo, e protege a mãe', async () => {
    const token = await loginAdmin();
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).post('/api/setores').set(auth).send({ code: 'MAE1' });
    const filho = await request(app).post('/api/setores').set(auth).send({ code: 'NUC1', parent: 'MAE1' });
    expect(filho.status).toBe(201);
    expect(filho.body.parent).toBe('MAE1');

    const semMae = await request(app).post('/api/setores').set(auth).send({ code: 'NUC2', parent: 'NAOEXISTE' });
    expect(semMae.status).toBe(404);
    expect(semMae.body.erro).toMatch(/NAOEXISTE não existe/);

    const mae = (await request(app).get('/api/setores')).body.find((s: { code: string }) => s.code === 'MAE1');
    const ciclo = await request(app).put(`/api/setores/${mae.id}`).set(auth).send({ parent: 'NUC1' });
    expect(ciclo.status).toBe(409); // MAE1 dentro do próprio filho

    const delMae = await request(app).delete(`/api/setores/${mae.id}`).set(auth);
    expect(delMae.status).toBe(409); // ainda tem o núcleo NUC1
    expect(delMae.body.erro).toMatch(/NUC1/);

    const solto = await request(app).put(`/api/setores/${filho.body.id}`).set(auth).send({ parent: null });
    expect(solto.status).toBe(200);
    expect(solto.body.parent).toBeNull(); // virou setor de topo
  });

  it('mover para o mesmo setor é 422', async () => {
    const token = await loginAdmin();
    const seges = (await request(app).get('/api/setores')).body.find((s: { code: string }) => s.code === 'SEGES');
    const r = await request(app)
      .post(`/api/setores/${seges.id}/mover`)
      .set('Authorization', `Bearer ${token}`)
      .send({ destino: 'SEGES' });
    expect(r.status).toBe(422);
  });
});

describe('Eventos (agenda)', () => {
  it('admin cria e edita; leitura pública ordenada por data', async () => {
    const token = await loginAdmin();
    const b = await request(app)
      .post('/api/eventos')
      .set('Authorization', `Bearer ${token}`)
      .send({ titulo: 'Reunião geral', data: '2026-08-20', hora: '10h', local: 'Auditório' });
    expect(b.status).toBe(201);
    const a = await request(app)
      .post('/api/eventos')
      .set('Authorization', `Bearer ${token}`)
      .send({ titulo: 'Prazo relatório', data: '2026-08-05' });
    expect(a.body.hora).toBeNull();

    const lista = await request(app).get('/api/eventos');
    expect(lista.status).toBe(200);
    const idx = (t: string) => lista.body.findIndex((e: { titulo: string }) => e.titulo === t);
    expect(idx('Prazo relatório')).toBeLessThan(idx('Reunião geral')); // ordenado por data

    const edit = await request(app)
      .put(`/api/eventos/${b.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ local: 'Sala 3' });
    expect(edit.body.local).toBe('Sala 3');
    expect(edit.body.titulo).toBe('Reunião geral');

    const dataRuim = await request(app)
      .post('/api/eventos')
      .set('Authorization', `Bearer ${token}`)
      .send({ titulo: 'X', data: '20/08/2026' });
    expect(dataRuim.status).toBe(422);
  });
});

describe('Salas de reunião', () => {
  it('admin cria sala; reserva; sobreposição é 409; encostar não conflita; fim antes do início é 422', async () => {
    const token = await loginAdmin();
    const auth = { Authorization: `Bearer ${token}` };
    const sala = await request(app).post('/api/salas').set(auth).send({ nome: 'Sala 1', descricao: '10 lugares' });
    expect(sala.status).toBe(201);

    const base = { salaId: sala.body.id, data: '2030-03-10' };
    const a = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'Diretoria', inicio: '09:00', fim: '10:00' });
    expect(a.status).toBe(201);
    expect(a.body.conflitos).toEqual([]);
    expect(a.body.criadas[0].criadoPor).toBeTypeOf('number');

    const sobre = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'X', inicio: '09:30', fim: '11:00' });
    expect(sobre.status).toBe(409);
    expect(sobre.body.erro).toMatch(/Sala 1 já está reservada das 09:00 às 10:00/);

    const encosta = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'Equipe', inicio: '10:00', fim: '11:00' });
    expect(encosta.status).toBe(201);

    const invertida = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'Y', inicio: '15:00', fim: '14:00' });
    expect(invertida.status).toBe(422);

    // editar para cima da outra também conflita
    const mover = await request(app).put(`/api/reservas/${encosta.body.criadas[0].id}`).set(auth).send({ inicio: '09:45' });
    expect(mover.status).toBe(409);

    const dia = await request(app).get('/api/reservas?de=2030-03-10&ate=2030-03-10'); // leitura pública
    expect(dia.status).toBe(200);
    expect(dia.body.map((r: { titulo: string }) => r.titulo)).toEqual(['Diretoria', 'Equipe']);
    expect((await request(app).get('/api/reservas?de=10/03/2030')).status).toBe(422);
  });

  it('sem token não reserva; gestor não mexe na reserva alheia; excluir a sala leva as reservas', async () => {
    const token = await loginAdmin();
    const auth = { Authorization: `Bearer ${token}` };
    const sala = await request(app).post('/api/salas').set(auth).send({ nome: 'Sala Temp' });
    const reserva = { salaId: sala.body.id, titulo: 'Admin', data: '2030-04-01', inicio: '08:00', fim: '09:00' };
    expect((await request(app).post('/api/reservas').send(reserva)).status).toBe(401);
    const doAdmin = await request(app).post('/api/reservas').set(auth).send(reserva);

    await request(app)
      .post('/api/contas')
      .set(auth)
      .send({ name: 'Gestora Salas', email: 'gsalas@test.local', senha: 'senha12345', role: 'gestor', setores: ['SEPO'], mustChangePassword: false });
    const g = await request(app).post('/api/auth/login').send({ email: 'gsalas@test.local', senha: 'senha12345' });
    const gAuth = { Authorization: `Bearer ${g.body.token}` };
    expect((await request(app).delete(`/api/reservas/${doAdmin.body.criadas[0].id}`).set(gAuth)).status).toBe(403);
    const propria = await request(app).post('/api/reservas').set(gAuth).send({ ...reserva, titulo: 'Gestora', inicio: '10:00', fim: '11:00' });
    expect(propria.status).toBe(201);
    expect((await request(app).delete(`/api/reservas/${propria.body.criadas[0].id}`).set(gAuth)).status).toBe(200);
    expect((await request(app).post('/api/salas').set(gAuth).send({ nome: 'Não pode' })).status).toBe(403);

    const del = await request(app).delete(`/api/salas/${sala.body.id}`).set(auth);
    expect(del.body.reservasRemovidas).toBe(1);
    expect((await request(app).get('/api/reservas?de=2030-04-01&ate=2030-04-01')).body).toEqual([]);
  });

  it('importa .ics para a sala: reimportar não duplica; conflito fica de fora com o motivo', async () => {
    const token = await loginAdmin();
    const auth = { Authorization: `Bearer ${token}` };
    const sala = await request(app).post('/api/salas').set(auth).send({ nome: 'Sala ICS' });
    await request(app)
      .post('/api/reservas')
      .set(auth)
      .send({ salaId: sala.body.id, titulo: 'Já marcada', data: '2030-05-02', inicio: '09:00', fim: '10:00' });
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:ev-1', 'SUMMARY:Planejamento', 'DTSTART:20300502T170000Z', 'DTEND:20300502T180000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:ev-2', 'SUMMARY:Choca', 'DTSTART:20300502T123000Z', 'DTEND:20300502T130000Z', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const enviar = () =>
      request(app).post(`/api/salas/${sala.body.id}/importar`).set(auth).attach('arquivo', Buffer.from(ics), 'agenda.ics');

    const r1 = await enviar();
    expect(r1.status).toBe(200);
    expect(r1.body.importadas).toBe(1);
    expect(r1.body.ignorados).toEqual([
      { titulo: 'Choca', data: '2030-05-02', motivo: 'conflito: Sala ICS já está reservada das 09:00 às 10:00 (Já marcada)' },
    ]);
    const dia = (await request(app).get('/api/reservas?de=2030-05-02&ate=2030-05-02')).body;
    expect(dia.find((r: { titulo: string }) => r.titulo === 'Planejamento')).toMatchObject({ inicio: '14:00', fim: '15:00', uid: 'ev-1' });

    const r2 = await enviar();
    expect(r2.body.importadas).toBe(0);
    expect(r2.body.ignorados.map((i: { motivo: string }) => i.motivo)).toContain('já importado');

    const errado = await request(app)
      .post(`/api/salas/${sala.body.id}/importar`)
      .set(auth)
      .attach('arquivo', Buffer.from('a;b'), 'pessoas.csv');
    expect(errado.status).toBe(422);
  });
});

describe('Salas virtuais e eventos que se repetem', () => {
  it('sala virtual: exige link, aceita eventos simultâneos e guarda "para quem é"', async () => {
    const auth = { Authorization: `Bearer ${await loginAdmin()}` };
    const meet = await request(app).post('/api/salas').set(auth).send({ nome: 'Reuniões abertas (Meet)', virtual: true });
    expect(meet.body.virtual).toBe(true);
    const base = { salaId: meet.body.id, data: '2030-06-03', inicio: '10:00', fim: '11:00' };

    const semLink = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'Sem link' });
    expect(semLink.status).toBe(422);
    expect(semLink.body.erro).toMatch(/sala virtual — informe o link/);
    const linkRuim = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'X', link: 'meet.google.com/abc' });
    expect(linkRuim.status).toBe(422);

    const a = await request(app)
      .post('/api/reservas')
      .set(auth)
      .send({ ...base, titulo: 'Apresentação do PPA', link: 'https://meet.google.com/aaa-bbbb-ccc', publico: 'Todos os servidores' });
    expect(a.status).toBe(201);
    expect(a.body.criadas[0]).toMatchObject({ publico: 'Todos os servidores', link: 'https://meet.google.com/aaa-bbbb-ccc' });
    const b = await request(app).post('/api/reservas').set(auth).send({ ...base, titulo: 'Outra ao mesmo tempo', link: 'https://meet.google.com/zzz' });
    expect(b.status).toBe(201); // virtual não tem conflito de horário
  });

  it('repetir toda semana cria a série; conflito pula só aquela data', async () => {
    const auth = { Authorization: `Bearer ${await loginAdmin()}` };
    const sala = await request(app).post('/api/salas').set(auth).send({ nome: 'Sala 201' });
    await request(app)
      .post('/api/reservas')
      .set(auth)
      .send({ salaId: sala.body.id, titulo: 'Treinamento', data: '2030-07-15', inicio: '09:00', fim: '12:00' });
    const serie = await request(app)
      .post('/api/reservas')
      .set(auth)
      .send({ salaId: sala.body.id, titulo: 'Semanal SEGES', data: '2030-07-01', inicio: '10:00', fim: '11:00', repetir: { freq: 'semanal', ate: '2030-07-29' } });
    expect(serie.status).toBe(201);
    expect(serie.body.criadas.map((r: { data: string }) => r.data)).toEqual(['2030-07-01', '2030-07-08', '2030-07-22', '2030-07-29']);
    expect(serie.body.conflitos).toEqual([{ data: '2030-07-15', motivo: 'Sala 201 já está reservada das 09:00 às 12:00 (Treinamento)' }]);
    const serieId = serie.body.criadas[0].serieId;
    expect(serie.body.criadas.every((r: { serieId: number }) => r.serieId === serieId)).toBe(true);

    // "esta e as seguintes": muda título/horário a partir de 22/07; 01 e 08 ficam
    const terceira = serie.body.criadas[2].id;
    const ed = await request(app).put(`/api/reservas/${terceira}?serie=1`).set(auth).send({ titulo: 'Semanal SEGES (novo horário)', inicio: '14:00', fim: '15:00' });
    expect(ed.status).toBe(200);
    expect(ed.body.atualizadas).toHaveLength(2);
    const julho = (await request(app).get('/api/reservas?de=2030-07-01&ate=2030-07-31')).body.filter((r: { serieId: number }) => r.serieId === serieId);
    expect(julho.map((r: { data: string; inicio: string }) => `${r.data} ${r.inicio}`)).toEqual([
      '2030-07-01 10:00', '2030-07-08 10:00', '2030-07-22 14:00', '2030-07-29 14:00',
    ]);
    expect((await request(app).put(`/api/reservas/${terceira}?serie=1`).set(auth).send({ data: '2030-07-23' })).status).toBe(422);

    // só esta ocorrência: pode mudar a data
    const so = await request(app).put(`/api/reservas/${serie.body.criadas[1].id}`).set(auth).send({ data: '2030-07-09' });
    expect(so.body.data).toBe('2030-07-09');

    // cancelar esta e as seguintes a partir da 3ª
    const del = await request(app).delete(`/api/reservas/${terceira}?serie=1`).set(auth);
    expect(del.body.removidas).toBe(2);
    const resto = (await request(app).get('/api/reservas?de=2030-07-01&ate=2030-07-31')).body.filter((r: { serieId: number }) => r.serieId === serieId);
    expect(resto).toHaveLength(2);
  });

  it('editar a série é tudo ou nada: um conflito recusa a edição inteira', async () => {
    const auth = { Authorization: `Bearer ${await loginAdmin()}` };
    const sala = await request(app).post('/api/salas').set(auth).send({ nome: 'Sala 202' });
    const serie = await request(app)
      .post('/api/reservas')
      .set(auth)
      .send({ salaId: sala.body.id, titulo: 'Diária', data: '2030-08-05', inicio: '08:00', fim: '09:00', repetir: { freq: 'dias-uteis', ate: '2030-08-11' } });
    expect(serie.body.criadas).toHaveLength(5); // seg a sex; sábado e domingo pulados
    await request(app).post('/api/reservas').set(auth).send({ salaId: sala.body.id, titulo: 'Bloqueio', data: '2030-08-08', inicio: '09:00', fim: '10:00' });
    const ed = await request(app).put(`/api/reservas/${serie.body.criadas[0].id}?serie=1`).set(auth).send({ fim: '09:30' });
    expect(ed.status).toBe(409);
    expect(ed.body.erro).toMatch(/^em 08\/08\/2030: Sala 202 já está reservada/);
    const dia5 = (await request(app).get('/api/reservas?de=2030-08-05&ate=2030-08-05')).body.find((r: { titulo: string }) => r.titulo === 'Diária');
    expect(dia5.fim).toBe('09:00'); // nada mudou
  });

  it('repetição longa demais ou que termina antes de começar é 422', async () => {
    const auth = { Authorization: `Bearer ${await loginAdmin()}` };
    const sala = (await request(app).get('/api/salas')).body[0];
    const base = { salaId: sala.id, titulo: 'X', data: '2030-01-01', inicio: '08:00', fim: '09:00' };
    expect((await request(app).post('/api/reservas').set(auth).send({ ...base, repetir: { freq: 'dias-uteis', ate: '2032-01-01' } })).status).toBe(422);
    expect((await request(app).post('/api/reservas').set(auth).send({ ...base, repetir: { freq: 'semanal', ate: '2029-12-01' } })).status).toBe(422);
  });
});

describe('Contas de acesso', () => {
  it('admin cria conta; com troca pendente não escreve; após trocar a senha, escreve', async () => {
    const token = await loginAdmin();
    const criada = await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Chefe do Setor', email: 'chefe@test.local', senha: 'senha-inicial-1' });
    expect(criada.status).toBe(201);
    expect(JSON.stringify(criada.body)).not.toContain('passwordHash');
    expect(criada.body.mustChangePassword).toBe(true); // padrão seguro

    const login1 = await request(app)
      .post('/api/auth/login')
      .send({ email: 'chefe@test.local', senha: 'senha-inicial-1' });
    expect(login1.status).toBe(200);
    expect(login1.body.user.mustChangePassword).toBe(true);

    // escrita bloqueada enquanto a troca estiver pendente
    const bloqueada = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${login1.body.token}`)
      .send({ title: 'X', body: 'Y' });
    expect(bloqueada.status).toBe(403);

    // troca a senha → token novo → escrita liberada, com autoria correta
    const troca = await request(app)
      .post('/api/auth/senha')
      .set('Authorization', `Bearer ${login1.body.token}`)
      .send({ senhaAtual: 'senha-inicial-1', novaSenha: 'senha-definitiva-2' });
    expect(troca.status).toBe(200);
    const liberada = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${troca.body.token}`)
      .send({ title: 'Do chefe', body: 'Publicado após trocar a senha' });
    expect(liberada.status).toBe(201);
    expect(liberada.body.autor).toBe('Chefe do Setor');
  });

  it('e-mail duplicado é 409', async () => {
    const token = await loginAdmin();
    const r = await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Outro', email: 'CHEFE@test.local', senha: 'qualquer-senha-8' });
    expect(r.status).toBe(409);
  });

  it('protege o último admin ativo e a própria conta', async () => {
    const token = await loginAdmin();
    const contas = (await request(app).get('/api/contas').set('Authorization', `Bearer ${token}`)).body;
    const eu = contas.find((c: { email: string }) => c.email === 'admin@test.local');
    const chefe = contas.find((c: { email: string }) => c.email === 'chefe@test.local');

    // rebaixa o chefe para leitor (permitido: ainda sobra o admin principal)
    const rebaixa = await request(app)
      .put(`/api/contas/${chefe.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'viewer' });
    expect(rebaixa.status).toBe(200);

    // agora o admin principal é o ÚLTIMO admin ativo: não pode ser rebaixado,
    // desativado nem excluído
    expect(
      (await request(app).put(`/api/contas/${eu.id}`).set('Authorization', `Bearer ${token}`).send({ role: 'viewer' }))
        .status,
    ).toBe(409);
    expect(
      (await request(app).put(`/api/contas/${eu.id}`).set('Authorization', `Bearer ${token}`).send({ ativo: false }))
        .status,
    ).toBe(409);
    expect(
      (await request(app).delete(`/api/contas/${eu.id}`).set('Authorization', `Bearer ${token}`)).status,
    ).toBe(409); // também é a própria conta
  });

  it('5 senhas erradas bloqueiam o login por 15 min (mesmo com a senha certa)', async () => {
    const token = await loginAdmin();
    await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Conta Bloqueável', email: 'bloqueio@test.local', senha: 'senha-valida-8', mustChangePassword: false });

    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').send({ email: 'bloqueio@test.local', senha: 'errada' });
      expect(r.status).toBe(401);
    }
    const bloqueado = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bloqueio@test.local', senha: 'senha-valida-8' });
    expect(bloqueado.status).toBe(429);
  });

  it('conta desativada não loga', async () => {
    const token = await loginAdmin();
    const criada = await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Desativada', email: 'desativada@test.local', senha: 'senha-valida-8', mustChangePassword: false });
    await request(app)
      .put(`/api/contas/${criada.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ativo: false });
    const r = await request(app)
      .post('/api/auth/login')
      .send({ email: 'desativada@test.local', senha: 'senha-valida-8' });
    expect(r.status).toBe(401);
  });
});

describe('Anexos em comunicados', () => {
  it('anexa, lista, baixa e remove; tipo proibido é 422', async () => {
    const token = await loginAdmin();
    const aviso = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Com anexo', body: 'segue anexo' });

    const anexado = await request(app)
      .post(`/api/avisos/${aviso.body.id}/anexos`)
      .set('Authorization', `Bearer ${token}`)
      .attach('arquivo', Buffer.from('conteudo do oficio'), 'oficio.pdf');
    expect(anexado.status).toBe(201);
    expect(anexado.body.anexos).toHaveLength(1);
    expect(anexado.body.anexos[0].nome).toBe('oficio.pdf');

    const anexoId = anexado.body.anexos[0].id;
    const download = await request(app).get(`/api/avisos/${aviso.body.id}/anexos/${anexoId}/download`);
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toContain('oficio.pdf');
    expect(download.body.toString()).toBe('conteudo do oficio');

    const proibido = await request(app)
      .post(`/api/avisos/${aviso.body.id}/anexos`)
      .set('Authorization', `Bearer ${token}`)
      .attach('arquivo', Buffer.from('MZ'), 'virus.exe');
    expect(proibido.status).toBe(422);

    const removido = await request(app)
      .delete(`/api/avisos/${aviso.body.id}/anexos/${anexoId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removido.status).toBe(200);
    expect((await request(app).get(`/api/avisos/${aviso.body.id}/anexos/${anexoId}/download`)).status).toBe(404);
  });
});

describe('Gestor por setor', () => {
  let tokenGestor = '';
  let avisoDoAdminId = 0;

  it('admin cria gestor de SEPO; gestor loga com os setores no perfil', async () => {
    const token = await loginAdmin();
    const criada = await request(app)
      .post('/api/contas')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Gestora do SEPO',
        email: 'gestora.sepo@test.local',
        senha: 'senha-gestora-1',
        role: 'gestor',
        setores: ['sepo'],
        mustChangePassword: false,
      });
    expect(criada.status).toBe(201);
    expect(criada.body.setores).toEqual(['SEPO']); // normalizado p/ caixa alta

    const aviso = await request(app)
      .post('/api/avisos')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Do admin', body: 'só o admin mexe' });
    avisoDoAdminId = aviso.body.id;

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'gestora.sepo@test.local', senha: 'senha-gestora-1' });
    expect(login.status).toBe(200);
    expect(login.body.user.setores).toEqual(['SEPO']);
    tokenGestor = login.body.token;
  });

  it('pessoas: cria/edita no próprio setor; fora dele é 403', async () => {
    const auth = { Authorization: `Bearer ${tokenGestor}` };
    const dentro = await request(app)
      .post('/api/pessoas')
      .set(auth)
      .send({ name: 'Servidor do SEPO', departmentCode: 'SEPO', departmentFull: 'SEPO' });
    expect(dentro.status).toBe(201);

    const fora = await request(app)
      .post('/api/pessoas')
      .set(auth)
      .send({ name: 'Servidor do IGPE', departmentCode: 'IGPE', departmentFull: 'IGPE' });
    expect(fora.status).toBe(403);

    const editaDentro = await request(app)
      .put(`/api/pessoas/${dentro.body.id}`)
      .set(auth)
      .send({ phoneExtension: '4001' });
    expect(editaDentro.status).toBe(200);

    // mover a pessoa para fora dos seus setores também é bloqueado
    const move = await request(app)
      .put(`/api/pessoas/${dentro.body.id}`)
      .set(auth)
      .send({ departmentCode: 'IGPE' });
    expect(move.status).toBe(403);

    // pessoa de outro setor (Beltrana é do IGPE): bloqueada
    const beltrana = (await request(app).get('/api/pessoas?busca=Beltrana')).body[0];
    expect((await request(app).put(`/api/pessoas/${beltrana.id}`).set(auth).send({ cargo: 'X' })).status).toBe(403);
  });

  it('comunicados: publica e edita os próprios; os de outros é 403', async () => {
    const auth = { Authorization: `Bearer ${tokenGestor}` };
    const meu = await request(app).post('/api/avisos').set(auth).send({ title: 'Da gestora', body: 'aviso do setor' });
    expect(meu.status).toBe(201);
    expect(meu.body.autor).toBe('Gestora do SEPO');

    expect((await request(app).put(`/api/avisos/${meu.body.id}`).set(auth).send({ body: 'revisado' })).status).toBe(200);
    expect((await request(app).put(`/api/avisos/${avisoDoAdminId}`).set(auth).send({ body: 'invasão' })).status).toBe(403);
    expect((await request(app).delete(`/api/avisos/${avisoDoAdminId}`).set(auth)).status).toBe(403);
  });

  it('rotas de administrador continuam vedadas ao gestor', async () => {
    const auth = { Authorization: `Bearer ${tokenGestor}` };
    expect((await request(app).get('/api/contas').set(auth)).status).toBe(403);
    expect((await request(app).post('/api/setores').set(auth).send({ code: 'XX', name: 'X' })).status).toBe(403);
    expect(
      (await request(app).post('/api/tiles').set(auth).send({ label: 'X', icon: 'badge', cor: '#1e73be', url: 'https://x.gov.br' }))
        .status,
    ).toBe(403);
    expect((await request(app).get('/api/auditoria').set(auth)).status).toBe(403);
  });
});

describe('Auditoria', () => {
  it('registra as ações e só o admin lê', async () => {
    const token = await loginAdmin();
    const r = await request(app).get('/api/auditoria').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(0);
    const acoes = r.body.map((x: { acao: string; alvo: string; quem: string }) => `${x.quem}|${x.acao}|${x.alvo}`);
    expect(acoes.some((a: string) => a.includes('publicou|comunicado'))).toBe(true);
    expect(acoes.some((a: string) => a.includes('Gestora do SEPO|cadastrou|pessoa'))).toBe(true);
    expect(acoes.some((a: string) => a.includes('entrou|sessão'))).toBe(true);

    expect((await request(app).get('/api/auditoria')).status).toBe(401);
  });
});

describe('Segurança', () => {
  it('o banco NÃO é servido por HTTP', async () => {
    for (const p of ['/data/intranet.json', '/../data/intranet.json', '/data/jwt-secret.key']) {
      expect((await request(app).get(p)).status).toBe(404);
    }
  });

  it('nenhuma resposta expõe hash de senha', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', senha: 'admin12345' });
    expect(JSON.stringify(login.body)).not.toContain('passwordHash');
    expect(JSON.stringify(login.body)).not.toContain('$2a$');
  });
});
