import { describe, expect, it } from 'vitest';
import { escapeHtml, html, layout, notFoundPage, raw } from '../../src/shared/http/html.ts';

describe('B0 html', () => {
  it('escapa valores interpolados (XSS) e preserva SafeHtml aninhado', () => {
    const evil = '<script>alert("x")</script>';
    const out = html`<p>${evil}</p>${html`<b>${'ok'}</b>`}${raw('<i>r</i>')}`.value;
    expect(out).toBe('<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p><b>ok</b><i>r</i>');
    expect(escapeHtml(`'&`)).toBe('&#39;&amp;');
  });

  it('arrays são concatenados e null/undefined/false não renderizam', () => {
    expect(html`${[1, 2, html`<br>`]}${null}${undefined}${false}`.value).toBe('12<br>');
  });

  it('layout mostra menu por papel e escapa o nome do usuário', () => {
    const page = layout({
      title: 'T',
      auth: { userId: 'u', role: 'organizer', name: '<Ana>', email: 'a@x' },
      body: html`<p>c</p>`,
    });
    expect(page).toContain('/organizer/events');
    expect(page).not.toContain('/my-tickets');
    expect(page).toContain('&lt;Ana&gt;');
  });

  it('404 genérico não depende de dados de recurso', () => {
    expect(notFoundPage()).toBe(notFoundPage());
    expect(notFoundPage()).toContain('data-page="not-found"');
  });
});
