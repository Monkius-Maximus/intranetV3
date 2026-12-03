import { type NextFunction, type Request, type Response, Router } from 'express';
import multer from 'multer';
import type { z } from 'zod';
import { type AuthedRequest, autenticar, exigirAdmin, exigirGestao } from '../auth';
import { config } from '../config';
import type { Repositorio } from '../data/repositorio';
import { Invalido, JaExiste } from '../domain/erros';
import {
  MAX_OCORRENCIAS,
  atualizarReservaSchema,
  atualizarSalaSchema,
  criarReservaSchema,
  criarSalaSchema,
  dataSchema,
  datasDaSerie,
} from '../domain/sala';
import { type IgnoradoIcs, hojeNoFuso, lerIcs } from '../sources/icsReservas';
import { auditar, idParam, validar } from './util';

// Salas de reunião: leitura pública (o quadro do dia é para todos). Salas são
// do admin; reservas, da gestão — quem reservou edita/exclui a própria, o
// admin qualquer uma.

const TAMANHO_MAXIMO_ICS = 5 * 1024 * 1024;
const uploadIcs = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANHO_MAXIMO_ICS, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (/\.ics$/i.test(file.originalname)) cb(null, true);
    else cb(new Error('envie um arquivo .ics (exportado do Google Agenda, Outlook…)'));
  },
});

function receberIcs(req: Request, res: Response, next: NextFunction): void {
  uploadIcs.single('arquivo')(req, res, (err) => {
    if (!err) return next();
    const msg =
      err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? `arquivo maior que ${TAMANHO_MAXIMO_ICS / 1024 / 1024} MB`
        : err.message || 'falha no upload';
    res.status(422).json({ erro: msg });
  });
}

export function montarSalas(repo: Repositorio): Router {
  const r = Router();

  r.get('/', async (_req, res) => {
    res.json(await repo.salas.listar());
  });

  r.post('/', autenticar, exigirAdmin, validar(criarSalaSchema), async (req, res) => {
    const sala = await repo.salas.criar(req.body);
    await auditar(repo, req, 'criou', 'sala', sala.nome);
    res.status(201).json(sala);
  });

  r.put('/:id', autenticar, exigirAdmin, validar(atualizarSalaSchema), async (req, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    const sala = await repo.salas.atualizar(id, req.body);
    await auditar(repo, req, 'editou', 'sala', sala.nome);
    res.json(sala);
  });

  r.delete('/:id', autenticar, exigirAdmin, async (req, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    const reservasRemovidas = await repo.salas.remover(id);
    await auditar(repo, req, 'excluiu', 'sala', `id ${id} (${reservasRemovidas} reserva(s) junto)`);
    res.json({ ok: true, reservasRemovidas });
  });

  // Importa uma agenda .ics para ESTA sala. Reimportar o mesmo arquivo não
  // duplica (UID); o que conflita com reservas existentes fica de fora e volta
  // na lista `ignorados`, com o motivo.
  r.post('/:id/importar', autenticar, exigirAdmin, receberIcs, async (req: AuthedRequest, res) => {
    const id = idParam(req, res);
    if (id === null) return;
    if (!req.file) {
      res.status(422).json({ erro: 'envie o arquivo .ics no campo "arquivo"' });
      return;
    }
    const sala = (await repo.salas.listar()).find((s) => s.id === id);
    if (!sala) {
      res.status(404).json({ erro: 'sala não encontrada' });
      return;
    }
    const { eventos, ignorados } = lerIcs(req.file.buffer.toString('utf8'), config.fuso, hojeNoFuso(config.fuso));
    const existentes = new Set(
      (await repo.reservas.listar()).filter((x) => x.salaId === id && x.uid).map((x) => x.uid),
    );
    const naoImportados: IgnoradoIcs[] = [...ignorados];
    let importadas = 0;
    for (const ev of eventos) {
      if (ev.uid && existentes.has(ev.uid)) {
        naoImportados.push({ titulo: ev.titulo, data: ev.data, motivo: 'já importado' });
        continue;
      }
      try {
        await repo.reservas.criar({
          salaId: id,
          titulo: ev.titulo.slice(0, 120),
          data: ev.data,
          inicio: ev.inicio,
          fim: ev.fim,
          responsavel: null,
          publico: null,
          link: ev.link,
          criadoPor: req.user!.sub,
          uid: ev.uid,
        });
        importadas += 1;
      } catch (e) {
        if (e instanceof JaExiste) naoImportados.push({ titulo: ev.titulo, data: ev.data, motivo: `conflito: ${e.message}` });
        else if (e instanceof Invalido) naoImportados.push({ titulo: ev.titulo, data: ev.data, motivo: e.message });
        else throw e;
      }
    }
    await auditar(repo, req, 'importou agenda', 'sala', `${sala.nome}: ${importadas} reserva(s) de ${req.file.originalname}`);
    res.json({ importadas, ignorados: naoImportados });
  });

  return r;
}

export function montarReservas(repo: Repositorio): Router {
  const r = Router();

  // ?de=AAAA-MM-DD&ate=AAAA-MM-DD (inclusive). Sem filtro: todas.
  r.get('/', async (req, res) => {
    const filtro: { de?: string; ate?: string } = {};
    for (const k of ['de', 'ate'] as const) {
      const v = req.query[k];
      if (v === undefined) continue;
      const ok = dataSchema.safeParse(v);
      if (!ok.success) {
        res.status(422).json({ erro: `${k}: data no formato AAAA-MM-DD` });
        return;
      }
      filtro[k] = ok.data;
    }
    res.json(await repo.reservas.listar(filtro));
  });

  // Quem reservou mexe na própria reserva; o admin, em todas.
  async function podeGerir(req: AuthedRequest, res: Response, id: number): Promise<boolean> {
    const reserva = await repo.reservas.obter(id);
    if (!reserva) {
      res.status(404).json({ erro: 'reserva não encontrada' });
      return false;
    }
    if (req.user!.role !== 'admin' && reserva.criadoPor !== req.user!.sub) {
      res.status(403).json({ erro: 'só é possível alterar as próprias reservas' });
      return false;
    }
    return true;
  }

  // Cria um evento — ou a série inteira, com `repetir: { freq, ate }`. Sempre
  // responde { criadas, conflitos }: numa série, as datas em conflito ficam de
  // fora e são listadas; se NENHUMA data couber, é 409.
  r.post('/', autenticar, exigirGestao, validar(criarReservaSchema), async (req: AuthedRequest, res) => {
    const { repetir, ...dados } = req.body as z.infer<typeof criarReservaSchema>;
    if (!repetir) {
      const reserva = await repo.reservas.criar({ ...dados, criadoPor: req.user!.sub, uid: null });
      await auditar(repo, req, 'reservou', 'sala', `${reserva.titulo} em ${reserva.data} ${reserva.inicio}-${reserva.fim}`);
      res.status(201).json({ criadas: [reserva], conflitos: [] });
      return;
    }
    const datas = datasDaSerie(dados.data, repetir.freq, repetir.ate);
    if (datas.length > MAX_OCORRENCIAS) {
      res.status(422).json({ erro: `repetição longa demais (${datas.length} datas; máximo ${MAX_OCORRENCIAS}) — encurte o "até"` });
      return;
    }
    const { criadas, conflitos } = await repo.reservas.criarSerie({ ...dados, criadoPor: req.user!.sub }, datas);
    if (criadas.length === 0) {
      res.status(409).json({ erro: `nenhuma data coube: ${conflitos[0].motivo}`, conflitos });
      return;
    }
    await auditar(repo, req, 'reservou série', 'sala', `${dados.titulo}: ${criadas.length} data(s) de ${dados.data} a ${repetir.ate}`);
    res.status(201).json({ criadas, conflitos });
  });

  // ?serie=1 aplica a esta ocorrência e às seguintes (as passadas ficam como
  // histórico). Na série não se muda a data — cada ocorrência tem a sua.
  r.put('/:id', autenticar, exigirGestao, validar(atualizarReservaSchema), async (req: AuthedRequest, res) => {
    const id = idParam(req, res);
    if (id === null || !(await podeGerir(req, res, id))) return;
    if (req.query.serie === '1') {
      if ('data' in req.body) {
        res.status(422).json({ erro: 'para mudar a data, edite só esta ocorrência' });
        return;
      }
      const atualizadas = await repo.reservas.atualizarSerie(id, req.body);
      await auditar(repo, req, 'editou série', 'sala', `${atualizadas[0].titulo}: ${atualizadas.length} data(s)`);
      res.json({ atualizadas });
      return;
    }
    const reserva = await repo.reservas.atualizar(id, req.body);
    await auditar(repo, req, 'editou reserva', 'sala', `${reserva.titulo} em ${reserva.data} ${reserva.inicio}-${reserva.fim}`);
    res.json(reserva);
  });

  r.delete('/:id', autenticar, exigirGestao, async (req: AuthedRequest, res) => {
    const id = idParam(req, res);
    if (id === null || !(await podeGerir(req, res, id))) return;
    const removidas =
      req.query.serie === '1' ? await repo.reservas.removerSerie(id) : [await repo.reservas.remover(id)];
    await auditar(repo, req, 'cancelou reserva', 'sala', `${removidas[0].titulo}: ${removidas.length} data(s) a partir de ${removidas[0].data}`);
    res.json({ ok: true, removidas: removidas.length });
  });

  return r;
}
