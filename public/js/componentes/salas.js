import { api } from '../core/api.js';
import { acaoAdmin } from '../core/dom.js';
import { dataLonga, esc, escAttr, ico } from '../core/ui.js';

// Salas de reunião — o quadro do dia. Uma coluna por sala: a trilha verde é o
// tempo livre; os blocos cinza, as reservas. Ao lado, "Reserve uma sala" (quem
// tem login de gestão) e a lista dos próximos eventos. Atualiza sozinho a cada
// 30 s, então serve também de painel numa TV na recepção.

const PX_HORA = 46; // altura de uma hora na trilha
const pad = (n) => String(n).padStart(2, '0');
const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dataDe = (iso) => new Date(`${iso}T12:00:00`);
const somarDias = (iso, n) => {
  const d = dataDe(iso);
  d.setDate(d.getDate() + n);
  return isoDe(d);
};
const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const horaAgora = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dataBR = (iso) => iso.split('-').reverse().join('/');

// Quem pode mexer numa reserva (o servidor impõe a mesma regra).
const podeGerir = (r, ctx) => ctx.admin || (ctx.gestao && r.criadoPor === ctx.usuario?.id);

export function renderSalas(el, ctx) {
  let dia = isoDe(new Date());
  let salas = [];

  async function pintar() {
    const hoje = isoDe(new Date());
    const agora = horaAgora();
    const [listaSalas, doDia, futuras] = await Promise.all([
      api('/salas'),
      api(`/reservas?de=${dia}&ate=${dia}`),
      api(`/reservas?de=${hoje}`),
    ]);
    salas = listaSalas;
    const nomeSala = new Map(salas.map((s) => [s.id, s.nome]));
    const ehHoje = dia === hoje;

    // Janela de horas: 07h–20h, alargada se houver reserva fora dela.
    const h0 = Math.min(7, ...doDia.map((r) => Math.floor(minutos(r.inicio) / 60)));
    const h1 = Math.max(20, ...doDia.map((r) => Math.ceil(minutos(r.fim) / 60)));
    const y = (hora) => ((minutos(hora) - h0 * 60) * PX_HORA) / 60;
    const alturaTrilha = (h1 - h0) * PX_HORA;

    const regua = Array.from({ length: h1 - h0 + 1 }, (_, i) => `<span style="top:${i * PX_HORA}px">${pad(h0 + i)}h</span>`).join('');

    const coluna = (s) => {
      const doSala = doDia.filter((r) => r.salaId === s.id);
      const atual = ehHoje ? doSala.find((r) => r.inicio <= agora && agora < r.fim) : null;
      const proxima = doSala.find((r) => !ehHoje || r.inicio > agora);
      const status = atual
        ? `<span class="sala-st ocupada">Em uso</span> ${esc(atual.titulo)}`
        : proxima
          ? `<span class="sala-st">${proxima.inicio}</span> ${esc(proxima.titulo)}`
          : `<span class="sala-st livre">${doSala.length ? 'Livre pelo resto do dia' : 'Não reservado'}</span>`;
      const blocos = doSala
        .map((r) => {
          const altura = Math.max(20, y(r.fim) - y(r.inicio));
          const dica = `${r.inicio}–${r.fim} · ${r.titulo}${r.responsavel ? ` · ${r.responsavel}` : ''}`;
          const conteudo = `<span class="h">${r.inicio}–${r.fim}</span><span class="t">${esc(r.titulo)}</span>${
            r.responsavel ? `<span class="r">${esc(r.responsavel)}</span>` : ''
          }`;
          const estilo = `top:${y(r.inicio)}px;height:${altura}px`;
          return podeGerir(r, ctx)
            ? `<button class="reserva-bloco editavel" data-id="${r.id}" style="${estilo}" title="${escAttr(dica)} (editar)">${conteudo}</button>`
            : `<div class="reserva-bloco" style="${estilo}" title="${escAttr(dica)}">${conteudo}</div>`;
        })
        .join('');
      const linhaAgora =
        ehHoje && agora >= hhmm(h0 * 60) && agora <= hhmm(h1 * 60) ? `<div class="agora" style="top:${y(agora)}px"></div>` : '';
      return `<div class="sala-col">
        <div class="sala-cab" title="${escAttr(s.descricao || '')}"><div class="n">${esc(s.nome)}</div><div class="s">${status}</div></div>
        <div class="sala-trilha ${ctx.gestao ? 'clicavel' : ''}" data-sala="${s.id}" style="height:${alturaTrilha}px"
          ${ctx.gestao ? 'title="Clique num horário livre para reservar"' : ''}>${blocos}${linhaAgora}</div>
      </div>`;
    };

    const proximos = futuras.filter((r) => r.data > hoje || r.fim > agora).slice(0, 8);
    const listaProximos = proximos.length
      ? proximos
          .map(
            (r) => `<li><div class="q">${r.data === hoje ? 'Hoje' : dataBR(r.data).slice(0, 5)} · ${r.inicio}–${r.fim}</div>
              <div class="t">${esc(r.titulo)}</div><div class="s">${esc(nomeSala.get(r.salaId) ?? '')}</div></li>`,
          )
          .join('')
      : '<li class="vazio">Nenhum evento marcado.</li>';

    el.innerHTML = `
      <div class="salas-head">
        <h1 class="page-title">Salas de reunião</h1>
        ${ctx.admin ? `<button class="btn btn-ghost gerenciar-salas">${ico('apartment', { size: 18 })} Gerenciar salas</button>` : ''}
      </div>
      <div class="salas-nav">
        <button class="btn btn-ghost dia-anterior">${ico('chevron_left', { size: 18 })} Dia anterior</button>
        <div class="salas-data">
          <strong>${dataBR(dia)}</strong><span>${esc(dataLonga(dataDe(dia)).split(',')[0])}</span>
          ${ehHoje ? `<span class="relogio">${agora} h</span>` : '<button class="link-ver ir-hoje">voltar para hoje</button>'}
        </div>
        <button class="btn btn-ghost prox-dia">Próximo dia ${ico('chevron_right', { size: 18 })}</button>
      </div>
      <div class="salas-layout">
        ${
          salas.length
            ? `<div class="salas-quadro"><div class="salas-regua" style="height:${alturaTrilha}px">${regua}</div>${salas.map(coluna).join('')}</div>`
            : `<div class="card"><p class="empty">Nenhuma sala cadastrada.${ctx.admin ? ' Use "Gerenciar salas" para criar.' : ''}</p></div>`
        }
        <aside class="salas-lado">
          ${
            ctx.gestao
              ? `<button class="btn btn-primary reservar" ${salas.length ? '' : 'disabled'}>${ico('add', { size: 18 })} Reserve uma sala</button>`
              : '<p class="hint">Para reservar, entre com sua conta de gestão.</p>'
          }
          <div class="side-card"><div class="title">Próximos eventos</div><ul class="proximos">${listaProximos}</ul></div>
        </aside>
      </div>`;

    el.querySelector('.dia-anterior').addEventListener('click', () => irPara(somarDias(dia, -1)));
    el.querySelector('.prox-dia').addEventListener('click', () => irPara(somarDias(dia, 1)));
    el.querySelector('.ir-hoje')?.addEventListener('click', () => irPara(hoje));
    el.querySelector('.gerenciar-salas')?.addEventListener('click', () => abrirGestaoSalas(ctx, pintar));
    el.querySelector('.reservar')?.addEventListener('click', () =>
      abrirReserva(ctx, salas, { salaId: salas[0]?.id, data: dia, inicio: '09:00', fim: '10:00' }, pintar),
    );
    el.querySelectorAll('.reserva-bloco.editavel').forEach((b) =>
      b.addEventListener('click', () => {
        const r = doDia.find((x) => String(x.id) === b.dataset.id);
        if (r) abrirReserva(ctx, salas, r, pintar);
      }),
    );
    // Clique num trecho livre da trilha: reserva começando ali (meia em meia hora).
    el.querySelectorAll('.sala-trilha.clicavel').forEach((t) =>
      t.addEventListener('click', (e) => {
        if (e.target !== t) return;
        const ini = Math.min(h0 * 60 + Math.floor((e.offsetY / PX_HORA) * 2) * 30, 23 * 60);
        abrirReserva(ctx, salas, { salaId: Number(t.dataset.sala), data: dia, inicio: hhmm(ini), fim: hhmm(ini + 60) }, pintar);
      }),
    );
  }

  function irPara(novoDia) {
    dia = novoDia;
    pintar();
  }

  // Relógio, linha do "agora" e reservas novas: repinta a cada 30 s enquanto a
  // tela estiver aberta (ao trocar de tela o elemento sai do DOM e o timer para).
  const timer = setInterval(() => {
    if (!el.isConnected) clearInterval(timer);
    else if (!document.querySelector('.overlay')) pintar();
  }, 30000);

  return pintar();
}

// ------------------------------------------------------------ reservar/editar
function abrirReserva(ctx, salas, r, aoSalvar) {
  const edicao = Boolean(r.id);
  const ov = document.createElement('div');
  ov.className = 'overlay center';
  ov.innerHTML = `
    <div class="modal modal-form" role="dialog" aria-modal="true">
      <h3>${edicao ? 'Editar reserva' : 'Reservar sala'}</h3>
      <div class="field"><label>Sala</label>
        <select name="salaId">${salas
          .map((s) => `<option value="${s.id}" ${s.id === r.salaId ? 'selected' : ''}>${esc(s.nome)}</option>`)
          .join('')}</select></div>
      <div class="field"><label>Título</label><input name="titulo" maxlength="120" value="${escAttr(r.titulo ?? '')}" placeholder="Ex.: Reunião de planejamento" /></div>
      <div class="field"><label>Data</label><input name="data" type="date" value="${escAttr(r.data)}" /></div>
      <div class="linha-2">
        <div class="field"><label>Início</label><input name="inicio" type="time" step="300" value="${escAttr(r.inicio)}" /></div>
        <div class="field"><label>Fim</label><input name="fim" type="time" step="300" value="${escAttr(r.fim)}" /></div>
      </div>
      <div class="field"><label>Responsável (opcional)</label><input name="responsavel" maxlength="120"
        value="${escAttr(r.responsavel ?? (edicao ? '' : ctx.usuario?.name ?? ''))}" /></div>
      <div class="modal-actions">
        ${edicao ? `<button class="btn btn-ghost excluir" style="color:var(--danger)">${ico('delete', { size: 17 })} Cancelar reserva</button>` : ''}
        <button class="btn btn-ghost fechar">Voltar</button>
        <button class="btn btn-primary salvar">${ico('check', { size: 17 })} ${edicao ? 'Salvar' : 'Reservar'}</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const fechar = () => ov.remove();
  ov.addEventListener('mousedown', (e) => {
    if (e.target === ov) fechar();
  });
  ov.querySelector('.fechar').addEventListener('click', fechar);
  ov.querySelector('[name=titulo]').focus();

  ov.querySelector('.salvar').addEventListener('click', () => {
    const v = (n) => ov.querySelector(`[name=${n}]`).value.trim();
    const corpo = {
      salaId: Number(v('salaId')),
      titulo: v('titulo'),
      data: v('data'),
      inicio: v('inicio'),
      fim: v('fim'),
      responsavel: v('responsavel') || null,
    };
    if (!corpo.titulo || !corpo.data || !corpo.inicio || !corpo.fim) {
      alert('Preencha título, data, início e fim.');
      return;
    }
    acaoAdmin(ctx, async () => {
      await api(edicao ? `/reservas/${r.id}` : '/reservas', { method: edicao ? 'PUT' : 'POST', body: JSON.stringify(corpo) });
      fechar();
      await aoSalvar();
    });
  });
  ov.querySelector('.excluir')?.addEventListener('click', () => {
    if (!confirm(`Cancelar a reserva "${r.titulo}"?`)) return;
    acaoAdmin(ctx, async () => {
      await api(`/reservas/${r.id}`, { method: 'DELETE' });
      fechar();
      await aoSalvar();
    });
  });
}

// -------------------------------------------------------- gerenciar salas
// Drawer do admin: criar, renomear, excluir e importar a agenda (.ics) de cada sala.
function abrirGestaoSalas(ctx, aoMudar) {
  let mudou = false;
  let salaImportando = null;
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `
    <div class="drawer" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <div><h2>Salas</h2><p>Crie as salas e, se quiser, importe a agenda de cada uma (.ics do Google Agenda / Outlook)</p></div>
        <button class="drawer-close" title="Fechar">${ico('close', { size: 22 })}</button>
      </div>
      <div class="drawer-body" id="salas-lista"></div>
      <div class="drawer-foot" style="flex-direction:column;align-items:stretch;gap:8px">
        <div class="lbl" style="font-size:12px;font-weight:600;color:var(--muted-2)">Nova sala</div>
        <div style="display:flex;gap:8px">
          <input name="ns-nome" placeholder="Nome (ex.: Sala 3)" maxlength="80" class="input-inline" style="width:150px" />
          <input name="ns-desc" placeholder="Descrição (opcional)" maxlength="255" class="input-inline" style="flex:1" />
          <button class="btn btn-primary btn-sm criar-sala">${ico('add', { size: 16 })} Criar</button>
        </div>
      </div>
      <input type="file" id="ics-arquivo" accept=".ics" style="display:none" />
    </div>`;
  document.body.appendChild(ov);

  const fechar = async () => {
    ov.remove();
    if (mudou) await aoMudar();
  };
  ov.addEventListener('mousedown', (e) => {
    if (e.target === ov) fechar();
  });
  ov.querySelector('.drawer-close').addEventListener('click', fechar);

  async function pintar() {
    const salas = await api('/salas');
    const lista = ov.querySelector('#salas-lista');
    lista.innerHTML = salas.length
      ? salas
          .map(
            (s) => `<div class="setor-row" data-id="${s.id}">
              <span class="badge-role setor">${ico('apartment', { size: 15 })}</span>
              <div class="meta"><div class="t">${esc(s.nome)}</div><div class="s">${esc(s.descricao || '—')}</div></div>
              <button class="row-btn imp" data-id="${s.id}" title="Importar agenda (.ics) para esta sala">${ico('attach_file', { size: 18 })}</button>
              <button class="row-btn ed" data-id="${s.id}" title="Editar">${ico('edit', { size: 18 })}</button>
              <button class="row-btn danger del" data-id="${s.id}" title="Excluir">${ico('delete', { size: 18 })}</button>
            </div>`,
          )
          .join('')
      : '<p class="empty">Nenhuma sala ainda.</p>';

    const sala = (b) => salas.find((x) => String(x.id) === b.dataset.id);
    lista.querySelectorAll('.del').forEach((b) =>
      b.addEventListener('click', () => {
        const s = sala(b);
        if (!confirm(`Excluir a sala ${s.nome}? As reservas dela também serão apagadas.`)) return;
        acaoAdmin(ctx, async () => {
          const r = await api(`/salas/${s.id}`, { method: 'DELETE' });
          mudou = true;
          if (r.reservasRemovidas) alert(`${r.reservasRemovidas} reserva(s) apagada(s) junto.`);
          await pintar();
        });
      }),
    );
    lista.querySelectorAll('.imp').forEach((b) =>
      b.addEventListener('click', () => {
        salaImportando = sala(b);
        ov.querySelector('#ics-arquivo').click();
      }),
    );
    lista.querySelectorAll('.ed').forEach((b) =>
      b.addEventListener('click', () => {
        const s = sala(b);
        const row = lista.querySelector(`.setor-row[data-id="${s.id}"]`);
        row.innerHTML = `
          <input name="e-nome" value="${escAttr(s.nome)}" maxlength="80" class="input-inline" style="width:130px" />
          <input name="e-desc" value="${escAttr(s.descricao || '')}" placeholder="Descrição" maxlength="255" class="input-inline" style="flex:1" />
          <button class="row-btn ok" title="Salvar">${ico('check', { size: 18 })}</button>
          <button class="row-btn cancel" title="Cancelar">${ico('close', { size: 18 })}</button>`;
        row.querySelector('.cancel').addEventListener('click', pintar);
        row.querySelector('.ok').addEventListener('click', () => {
          const nome = row.querySelector('[name=e-nome]').value.trim();
          const descricao = row.querySelector('[name=e-desc]').value.trim() || null;
          if (!nome) {
            alert('O nome da sala não pode ficar em branco.');
            return;
          }
          acaoAdmin(ctx, async () => {
            await api(`/salas/${s.id}`, { method: 'PUT', body: JSON.stringify({ nome, descricao }) });
            mudou = true;
            await pintar();
          });
        });
      }),
    );
  }

  const inputIcs = ov.querySelector('#ics-arquivo');
  inputIcs.addEventListener('change', () => {
    const arquivo = inputIcs.files[0];
    inputIcs.value = '';
    if (!arquivo || !salaImportando) return;
    const fd = new FormData();
    fd.append('arquivo', arquivo);
    acaoAdmin(ctx, async () => {
      const r = await api(`/salas/${salaImportando.id}/importar`, { method: 'POST', body: fd });
      mudou = true;
      alert(resumoImportacao(salaImportando.nome, r));
    });
  });

  ov.querySelector('.criar-sala').addEventListener('click', () => {
    const nome = ov.querySelector('[name=ns-nome]').value.trim();
    const descricao = ov.querySelector('[name=ns-desc]').value.trim() || null;
    if (!nome) {
      alert('Informe o nome da sala.');
      return;
    }
    acaoAdmin(ctx, async () => {
      await api('/salas', { method: 'POST', body: JSON.stringify({ nome, descricao }) });
      ov.querySelector('[name=ns-nome]').value = '';
      ov.querySelector('[name=ns-desc]').value = '';
      mudou = true;
      await pintar();
    });
  });

  pintar();
}

// "12 importadas; ficaram de fora: 30 já passou, 2 recorrentes…" — agrupado
// por motivo, com os conflitos nomeados (são os que pedem ação de alguém).
function resumoImportacao(nomeSala, r) {
  const porMotivo = new Map();
  for (const i of r.ignorados) {
    const k = i.motivo.startsWith('conflito') ? 'conflito com reserva existente' : i.motivo;
    porMotivo.set(k, (porMotivo.get(k) ?? 0) + 1);
  }
  const linhas = [`${nomeSala}: ${r.importadas} reserva(s) importada(s).`];
  if (porMotivo.size) {
    linhas.push('', 'Ficaram de fora:');
    for (const [motivo, n] of porMotivo) linhas.push(`• ${n} — ${motivo}`);
  }
  const conflitos = r.ignorados.filter((i) => i.motivo.startsWith('conflito'));
  if (conflitos.length) {
    linhas.push('', 'Conflitos (resolva à mão):');
    for (const c of conflitos.slice(0, 6)) linhas.push(`• ${dataBR(c.data)} — ${c.titulo}`);
    if (conflitos.length > 6) linhas.push(`• … e mais ${conflitos.length - 6}`);
  }
  return linhas.join('\n');
}
