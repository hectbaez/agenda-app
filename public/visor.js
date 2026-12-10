// Visor de archivos adjuntos (imágenes y PDF) dentro de la app: no abre otra pestaña, así que siempre se puede volver.
// - «‹ Volver» siempre visible; también cierra con el botón/gesto «atrás» del navegador (iPhone, Android) y con Esc.
// - Varias imágenes: flechas, deslizar con el dedo o teclas ← →. Tocar la imagen la amplía.
export function crearVisor({ el, esc, urlArchivo }) {
  let caja = null, lista = [], i = 0, ampliada = false, tocar = null;
  // El visor de PDF del iPhone/iPad no deja ver todas las páginas dentro de la página: allí se ofrece abrirlo aparte
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function pintar() {
    const a = lista[i], url = urlArchivo(a.id), esImg = a.mime.startsWith('image/');
    caja.querySelector('.t').textContent = a.nombre + (lista.length > 1 ? `  (${i + 1}/${lista.length})` : '');
    const ab = caja.querySelector('.ab'); ab.dataset.arch = a.id; ab.href = url;
    const cuerpo = caja.querySelector('.visor-cuerpo');
    cuerpo.classList.toggle('zoom', ampliada && esImg);
    cuerpo.scrollTo?.(0, 0);
    if (esImg) cuerpo.innerHTML = `<img data-arch="${esc(a.id)}" src="${esc(url)}" alt="${esc(a.nombre)}" draggable="false">`;
    else if (ios) cuerpo.innerHTML = `<div class="visor-pdf"><div style="font-size:52px">📄</div><p>${esc(a.nombre)}</p>
      <a class="btn" data-arch="${esc(a.id)}" href="${esc(url)}" target="_blank" rel="noopener">Abrir PDF</a>
      <p class="sub" style="color:#ddd;font-size:13px">Se abre en el visor de tu iPhone. Para volver a la app, usa «‹ Atrás» o cierra esa pestaña.</p></div>`;
    else cuerpo.innerHTML = `<iframe data-arch="${esc(a.id)}" src="${esc(url)}" title="${esc(a.nombre)}"></iframe>`;
    for (const b of caja.querySelectorAll('.nav')) b.hidden = lista.length < 2;
  }
  function ir(d) { if (lista.length < 2) return; i = (i + d + lista.length) % lista.length; ampliada = false; pintar(); }

  function teclas(e) {
    if (e.key === 'Escape') { e.stopPropagation(); atras(); }
    else if (e.key === 'ArrowLeft') ir(-1);
    else if (e.key === 'ArrowRight') ir(1);
  }
  // «Atrás» del navegador cierra el visor (no la app): al abrir se añade una entrada al historial
  function alAtras() { quitar(); }
  function atras() { if (history.state?.visor) history.back(); else quitar(); }
  function quitar() {
    if (!caja) return;
    caja.remove(); caja = null;
    removeEventListener('popstate', alAtras); document.removeEventListener('keydown', teclas, true);
  }

  function abrir(archivos, indice = 0) {
    if (!archivos?.length) return;
    quitar();
    lista = archivos; i = Math.min(Math.max(indice, 0), lista.length - 1); ampliada = false;
    caja = el(`<div class="visor" role="dialog" aria-modal="true" aria-label="Archivo adjunto">
      <div class="visor-top"><button type="button" class="btn sm vol">‹ Volver</button><span class="t"></span>
        <a class="btn sec sm ab" target="_blank" rel="noopener" title="Abrir aparte">↗</a></div>
      <div class="visor-cuerpo"></div>
      <button type="button" class="visor-flecha nav ant" aria-label="Anterior">‹</button>
      <button type="button" class="visor-flecha nav sig" aria-label="Siguiente">›</button></div>`);
    caja.querySelector('.vol').onclick = atras;
    caja.querySelector('.ant').onclick = () => ir(-1);
    caja.querySelector('.sig').onclick = () => ir(1);
    const cuerpo = caja.querySelector('.visor-cuerpo');
    cuerpo.addEventListener('click', e => { if (e.target.tagName === 'IMG') { ampliada = !ampliada; cuerpo.classList.toggle('zoom', ampliada); if (!ampliada) cuerpo.scrollTo?.(0, 0); } });
    cuerpo.addEventListener('touchstart', e => { tocar = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
    cuerpo.addEventListener('touchend', e => {
      if (!tocar || ampliada) return;
      const dx = e.changedTouches[0].clientX - tocar.x, dy = e.changedTouches[0].clientY - tocar.y; tocar = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) ir(dx < 0 ? 1 : -1); // deslizar entre imágenes
    }, { passive: true });
    document.body.append(caja);
    history.pushState({ visor: true }, '');
    addEventListener('popstate', alAtras);
    document.addEventListener('keydown', teclas, true);
    pintar();
    caja.querySelector('.vol').focus();
  }

  return { abrir, cerrar: atras };
}
