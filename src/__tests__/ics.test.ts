import { describe, expect, it } from 'vitest';
import { lerIcs } from '../sources/icsReservas';

const FUSO = 'America/Recife'; // UTC-3, sem horário de verão
const HOJE = '2026-12-01';

const cal = (...eventos: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...eventos.flatMap((e) => ['BEGIN:VEVENT', e, 'END:VEVENT']), 'END:VCALENDAR'].join(
    '\r\n',
  );

describe('Leitor de .ics', () => {
  it('UTC (Z) vira o relógio de Recife; título com escapes e linha dobrada', () => {
    const r = lerIcs(
      cal('UID:a1\r\nSUMMARY:Reunião\\, diretoria\r\n  geral\r\nDTSTART:20261210T120000Z\r\nDTEND:20261210T133000Z'),
      FUSO,
      HOJE,
    );
    expect(r.ignorados).toEqual([]);
    expect(r.eventos).toEqual([
      { uid: 'a1', titulo: 'Reunião, diretoria geral', data: '2026-12-10', inicio: '09:00', fim: '10:30', link: null },
    ]);
  });

  it('TZID de outro fuso é convertido; sem fuso (flutuante) fica como está', () => {
    const r = lerIcs(
      cal(
        'UID:b1\r\nSUMMARY:Call Lisboa\r\nDTSTART;TZID=Europe/Lisbon:20261210T150000\r\nDTEND;TZID=Europe/Lisbon:20261210T160000',
        'UID:b2\r\nSUMMARY:Local\r\nDTSTART:20261211T080000\r\nDURATION:PT45M',
      ),
      FUSO,
      HOJE,
    );
    // Lisboa em dezembro = UTC+0 -> Recife UTC-3
    expect(r.eventos.map((e) => [e.titulo, e.data, e.inicio, e.fim])).toEqual([
      ['Call Lisboa', '2026-12-10', '12:00', '13:00'],
      ['Local', '2026-12-11', '08:00', '08:45'],
    ]);
  });

  it('dia inteiro ocupa o dia; alarme (VALARM) não sobrescreve o evento', () => {
    const r = lerIcs(
      cal(
        'UID:c1\r\nSUMMARY:Treinamento\r\nDTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216\r\nBEGIN:VALARM\r\nSUMMARY:lembrete\r\nTRIGGER:-PT10M\r\nEND:VALARM',
      ),
      FUSO,
      HOJE,
    );
    expect(r.eventos).toEqual([{ uid: 'c1', titulo: 'Treinamento', data: '2026-12-15', inicio: '00:00', fim: '23:59', link: null }]);
  });

  it('link do Google Meet (X-GOOGLE-CONFERENCE) vem junto', () => {
    const r = lerIcs(
      cal('UID:m1\r\nSUMMARY:Online\r\nDTSTART:20261210T120000Z\r\nDTEND:20261210T130000Z\r\nX-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij'),
      FUSO,
      HOJE,
    );
    expect(r.eventos[0].link).toBe('https://meet.google.com/abc-defg-hij');
  });

  it('deixa de fora, com o motivo: recorrente, passado, cancelado, vários dias', () => {
    const r = lerIcs(
      cal(
        'SUMMARY:Semanal\r\nDTSTART:20261210T120000Z\r\nDTEND:20261210T130000Z\r\nRRULE:FREQ=WEEKLY',
        'SUMMARY:Antigo\r\nDTSTART:20261110T120000Z\r\nDTEND:20261110T130000Z',
        'SUMMARY:Cancelado\r\nSTATUS:CANCELLED\r\nDTSTART:20261210T120000Z\r\nDTEND:20261210T130000Z',
        'SUMMARY:Congresso\r\nDTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261223',
        'SUMMARY:Madrugada\r\nDTSTART:20261210T230000\r\nDTEND:20261211T010000',
      ),
      FUSO,
      HOJE,
    );
    expect(r.eventos).toEqual([]);
    expect(r.ignorados.map((i) => [i.titulo, i.motivo])).toEqual([
      ['Semanal', 'evento recorrente (ainda não suportado)'],
      ['Antigo', 'já passou'],
      ['Cancelado', 'cancelado'],
      ['Congresso', 'dura mais de um dia'],
      ['Madrugada', 'atravessa a meia-noite'],
    ]);
  });

  it('arquivo que não é agenda é recusado', () => {
    expect(() => lerIcs('nome;email\nfulano;f@x', FUSO, HOJE)).toThrow(/não parece ser uma agenda/);
  });
});
