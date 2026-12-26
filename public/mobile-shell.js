/* ============================================================
   SHELL MÓVIL — portada tipo app de banca
   ------------------------------------------------------------
   Debajo de 768px la página deja de ser "escritorio encogido":
   la cabecera flotante se apaga y arriba del centro aparece el
   bloque #mshell con barra propia y tarjeta de saldo. Los métodos
   de pago y los gráficos pasan a carruseles con puntos, y el feed
   del día se va a un panel que entra desde la derecha.

   Principio: NADA se duplica. Los tres bloques que la portada
   necesita ya existen en el HTML de escritorio, así que se MUEVEN
   con appendChild y se devuelven a su hueco original al volver a
   pantalla ancha. Por eso app.js sigue funcionando sin tocar:
   #currentBalance es el mismo nodo, sólo cambia de padre.

   El resumen del ciclo NO sube a la portada: se queda en el cajón
   lateral, a un toque de "Rubros".
   ============================================================ */
(function () {
    'use strict';

    var MQ = window.matchMedia('(max-width: 768px)');

    /* Cada pieza guarda de dónde salió para poder regresarla exactamente
       al mismo sitio (padre + hermano siguiente), no sólo al mismo padre. */
    var piezas = [];

    function registrar(nodo, destino) {
        if (!nodo || !destino) return;
        piezas.push({
            nodo: nodo,
            destino: destino,
            padre: nodo.parentNode,
            antesDe: nodo.nextElementSibling
        });
    }

    function aplicar(esMovil) {
        piezas.forEach(function (p) {
            var quiere = esMovil ? p.destino : p.padre;
            if (p.nodo.parentNode === quiere) return;
            if (esMovil) {
                p.destino.appendChild(p.nodo);
            } else if (p.antesDe && p.antesDe.parentNode === p.padre) {
                p.padre.insertBefore(p.nodo, p.antesDe);
            } else {
                p.padre.appendChild(p.nodo);
            }
        });
        document.body.classList.toggle('is-mshell', esMovil);
    }

    /* ========================================================
       CARRUSELES CON PUNTOS
       --------------------------------------------------------
       Dos filas deslizables comparten la misma mecánica: los
       métodos de pago y los dos gráficos. En vez de dos scripts
       casi iguales, una sola función que añade los puntos, los
       mantiene sincronizados con el desplazamiento y —si se le
       pide— pasa de tarjeta sola cada cierto tiempo.

       El giro automático se detiene en cuanto el usuario toca:
       una tarjeta que se mueve sola bajo el dedo es lo contrario
       de una ayuda. Vuelve a arrancar tras unos segundos quieto.
       ======================================================== */
    var REDUCIDO = window.matchMedia('(prefers-reduced-motion: reduce)');

    function carrusel(deck, autoMs) {
        if (!deck || !deck.parentNode) return;

        /* Marca de "hay más a este lado": la usa el CSS para desvanecer
           el borde por donde el contenido se sale, en vez de cortarlo a
           cuchillo. */
        deck.classList.add('mcut');

        var puntos = document.createElement('div');
        puntos.className = 'mdots';
        /* Los botones permiten cambiar de tarjeta también con teclado. */
        puntos.setAttribute('aria-label', 'Elegir tarjeta');
        deck.parentNode.insertBefore(puntos, deck.nextSibling);

        var pausaHasta = 0;   /* marca de tiempo hasta la que no se gira */
        var propio = 0;       /* fin del último desplazamiento provocado por aquí */
        var visible = true;

        /* Las tarjetas ocultas (el tercer gráfico vive con display:none)
           no cuentan: si contaran, un punto no llevaría a ninguna parte. */
        function tarjetas() {
            return Array.prototype.filter.call(deck.children, function (el) {
                return el.offsetWidth > 0;
            });
        }

        function inicio(el) {
            return el.getBoundingClientRect().left -
                deck.getBoundingClientRect().left + deck.scrollLeft;
        }

        function indice() {
            var t = tarjetas(), i = 0, mejor = Infinity;
            t.forEach(function (el, n) {
                var d = Math.abs(inicio(el) - deck.scrollLeft);
                if (d < mejor) { mejor = d; i = n; }
            });
            return i;
        }

        function pintar() {
            var n = tarjetas().length;
            if (puntos.children.length !== n) {
                puntos.innerHTML = '';
                for (var i = 0; i < n; i++) {
                    var dot=document.createElement('button');
                    dot.type='button';dot.className='mdot';
                    var titulo=tarjetas()[i].querySelector('h2');dot.setAttribute('aria-label',titulo?titulo.textContent.trim():'Tarjeta '+(i+1));
                    puntos.appendChild(dot);
                }
            }
            puntos.style.display = n > 1 ? '' : 'none';
            var act = indice();
            Array.prototype.forEach.call(puntos.children, function (p, i) {
                p.classList.toggle('is-on', i === act);
                p.setAttribute('aria-pressed', String(i === act));
            });

            /* El desvanecido sólo se enciende en el lado que de verdad
               esconde algo: al principio del mazo, con la primera tarjeta
               pegada al margen, un velo a la izquierda sólo la ensuciaría. */
            var tope = deck.scrollWidth - deck.clientWidth;
            deck.classList.toggle('is-cut-l', deck.scrollLeft > 4);
            deck.classList.toggle('is-cut-r', deck.scrollLeft < tope - 4);
        }

        function irA(i) {
            var t = tarjetas();
            if (!t[i]) return;
            propio = Date.now() + 700;
            deck.scrollTo({ left: inicio(t[i]), behavior: REDUCIDO.matches?'instant':'smooth' });
        }

        function pausar() { pausaHasta = Date.now() + 9000; }

        deck.addEventListener('scroll', function () {
            pintar();
            /* Un desplazamiento que no salió de aquí es del usuario */
            if (Date.now() > propio) pausar();
        }, { passive: true });

        ['pointerdown', 'touchstart', 'wheel'].forEach(function (ev) {
            deck.addEventListener(ev, pausar, { passive: true });
        });

        puntos.addEventListener('click', function (e) {
            var i = Array.prototype.indexOf.call(puntos.children, e.target);
            if (i >= 0) { pausar(); irA(i); }
        });

        /* app.js reconstruye el mazo de métodos con innerHTML en cada
           render: sin esto los puntos se quedarían con la cuenta vieja. */
        new MutationObserver(pintar).observe(deck, { childList: true });

        // Preserve the selected card when rotation or layout changes its width.
        if (window.ResizeObserver) {
            var lastWidth=deck.clientWidth, selected=0;
            deck.addEventListener('scroll',function(){selected=indice();},{passive:true});
            new ResizeObserver(function(){
                if(deck.clientWidth===lastWidth)return;
                lastWidth=deck.clientWidth;
                var cards=tarjetas();
                if(MQ.matches&&cards[selected])deck.scrollTo({left:inicio(cards[selected]),behavior:'instant'});
                pintar();
            }).observe(deck);
        }

        if (window.IntersectionObserver) {
            new IntersectionObserver(function (e) {
                visible = e[0].isIntersecting;
            }, { threshold: 0.35 }).observe(deck);
        }

        pintar();

        if (!autoMs) return;
        setInterval(function () {
            if (!MQ.matches || !visible || document.hidden) return;
            if (REDUCIDO.matches || Date.now() < pausaHasta) return;
            var t = tarjetas();
            if (t.length < 2) return;
            irA((indice() + 1) % t.length);
        }, autoMs);
    }

    /* ========================================================
       LA CORTINA LÍQUIDA
       --------------------------------------------------------
       La usan el historial (entra por la derecha), Mi resumen y
       Personal Yei (por la izquierda). Dos capas de color entran por delante del panel
       y las tres llevan un canto en forma de ola que se estira al
       moverse y se aplana al llegar. La forma no cambia nunca: sólo
       se desplaza y se escala.

       o.lado       1 por la derecha, -1 por la izquierda
       o.cabecera   colores del borde de la cabecera del panel, de arriba abajo
       o.alto()     hasta dónde llega esa cabecera, si no es sólo la barra
       o.boton      el que abre: a su altura queda la cresta de la ola
       o.filas()    lo que entra en cascada al abrir
       o.alCerrar() cuando ya terminó de salir
       ======================================================== */
    function cortina(panel, o) {
        var CURVA = 'cubic-bezier(.32,.72,0,1)';   /* la de las ventanas de iOS */
        var CORTINA = 'cubic-bezier(.5,.04,.12,1)';
        var enCurso = [], lado = o.lado;
        var tonos = {
            luz: [[0, '#8FB6FF'], [.45, '#4C86FF'], [.68, '#8F86F2'], [.85, '#F28C80'], [1, '#FF8A3D']],
            marca: [[0, '#0B2C8F'], [.6, '#0F49CC'], [1, '#165FFA']],
            panel: o.cabecera.concat([[1, 'var(--ola-bg)']])
        };
        var olas = Object.keys(tonos).map(function (tono, i) {
            var capa = document.createElement('div'), id = 'ola-' + panel.id + '-' + tono;
            capa.className = 'ola ola--' + tono + (lado < 0 ? ' ola--izq' : '') + ' ola--de-' + panel.id;
            capa.setAttribute('aria-hidden', 'true');
            capa.innerHTML = '<svg preserveAspectRatio="none"><linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0">'
                + tonos[tono].map(function (t) { return '<stop offset="' + t[0] + '" style="stop-color:' + t[1] + '"/>'; }).join('')
                + '</linearGradient><path fill="url(#' + id + ')"' + (lado < 0 ? ' transform="matrix(-1 0 0 1 100 0)"' : '') + '/></svg>';
            panel.parentNode.insertBefore(capa, i < 2 ? panel : panel.nextSibling);
            return { capa: capa, canto: capa.firstChild, tinte: capa.querySelector('linearGradient'), trazo: capa.querySelector('path') };
        });

        function x(n, unidad) { return 'translateX(' + n * lado + (unidad || '%') + ')'; }
        function lugar(el) { return getComputedStyle(el).transform; }
        function mostrar(si) {
            panel.classList.toggle('is-moving', si);
            olas.forEach(function (ola) { ola.capa.classList.toggle('is-on', si); });
        }
        function parar() {
            enCurso.forEach(function (a) { a.cancel(); });
            enCurso = [];
        }
        // La cresta de la ola queda a la altura del dedo o del botón que abre.
        function formar(y) {
            var h = panel.offsetHeight, c = Math.max(h * .34, Math.min(h * .84, y));
            var alto = o.alto ? o.alto() : panel.firstElementChild.offsetHeight;
            olas.forEach(function (ola, i) {
                var k = c - (2 - i) * h * .05;
                ola.canto.setAttribute('viewBox', '0 0 100 ' + h);
                ola.tinte.setAttribute('y2', i < 2 ? h : alto);
                ola.trazo.setAttribute('d', 'M101 ' + (k - h * .62) + 'C101 ' + (k - h * .26) + ' 0 ' + (k - h * .3) + ' 0 ' + k
                    + 'C0 ' + (k + h * .26) + ' 101 ' + (k + h * .22) + ' 101 ' + (k + h * .56) + 'Z');
            });
        }
        // Lo que está a la vista entra en cascada detrás de la ola.
        function cascada() {
            o.filas().filter(function (el) { return el.offsetHeight; }).slice(0, 14).forEach(function (el, i) {
                el.animate({ opacity: [0, 1], transform: [x(56, 'px'), 'none'] },
                    { duration: 460, delay: 170 + i * 20, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
            });
        }

        return {
            // Dónde está todo ahora mismo, para seguir desde ahí.
            ahora: function () {
                return {
                    dedo: !!panel.style.transform,
                    capas: olas.map(function (ola) { return lugar(ola.capa); }),
                    cantos: olas.map(function (ola) { return lugar(ola.canto); })
                };
            },
            tomar: function (y) { parar(); formar(y); mostrar(true); },
            /* p: 0 = fuera de pantalla · 1 = del todo dentro */
            arrastrar: function (p) {
                panel.style.transform = x((1 - p) * 100);
                // A mitad de camino la ola va más estirada y las capas se separan más.
                var tira = Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
                olas.forEach(function (ola, i) {
                    ola.capa.style.transform = x((1 - p) * 100 - (2 - i) * tira * 7 + (i < 2 ? 9 * p : 0));
                    ola.canto.style.transform = 'scaleX(' + (tira * .8).toFixed(3) + ')';
                });
            },
            soltar: function () {
                panel.style.transform = '';
                olas.forEach(function (ola) { ola.capa.style.transform = ola.canto.style.transform = ''; });
            },
            mover: function (si, conCascada, estabaAbierto, ahora) {
                var movia = enCurso.length > 0;
                parar();
                function terminar() {
                    parar();
                    mostrar(false);
                    if (!si && o.alCerrar) o.alCerrar();
                }
                if (REDUCIDO.matches || !MQ.matches || !panel.animate) { terminar(); return; }

                var entera = !movia && !ahora.dedo && (si || estabaAbierto);   // de punta a punta, sin venir de un gesto
                mostrar(true);   // antes de medir: sin esta clase el panel cerrado reinicia lo suyo
                if (entera) {
                    var boton = o.boton.getBoundingClientRect();
                    formar(boton.height ? boton.top : panel.offsetHeight);
                }
                var fuera = x(101), dura = entera ? (si ? 600 : 460) : 420, curva = entera ? CORTINA : CURVA;
                olas.forEach(function (ola, i) {
                    // Al abrir va delante la luz; al cerrar se marcha primero el panel.
                    var opciones = { duration: dura, delay: entera ? (si ? i : 2 - i) * 55 : 0, easing: curva, fill: 'both' };
                    // Dentro, las capas de color acaban un poco más adentro: no asoman por las esquinas del panel.
                    var dentro = i < 2 ? x(34, 'px') : 'none';
                    var viaje = { transform: [entera ? (si ? fuera : dentro) : ahora.capas[i], si ? dentro : fuera] };
                    enCurso.push(ola.capa.animate(viaje, opciones), ola.canto.animate(
                        entera ? { transform: ['scaleX(0)', 'scaleX(1)', si ? 'scaleX(0)' : 'scaleX(.5)'], offset: [0, si ? .34 : .5, 1], easing: ['ease-out', 'cubic-bezier(.4,0,.2,1)', 'linear'] }
                            : { transform: [ahora.cantos[i], 'scaleX(' + (si ? 0 : .7) + ')'] },
                        Object.assign({}, opciones, { easing: entera ? 'linear' : curva })));
                    if (i === 2) enCurso.push(panel.animate(viaje, opciones));
                });
                if (si && conCascada && entera) cascada();
                Promise.all(enCurso.map(function (a) { return a.finished; })).then(terminar, function () { /* interrumpida */ });
            }
        };
    }

    /* ========================================================
       MI RESUMEN — panel izquierdo de Rubros
       --------------------------------------------------------
       app.js lo abre y lo cierra desde varios sitios con la clase
       open; aquí sólo se mira esa clase y se le pone movimiento.
       ======================================================== */
    function resumen() {
        var panel = document.getElementById('sidebar'), boton = document.getElementById('bnavMenu');
        if (!panel || !boton) return;
        var abierto = panel.classList.contains('open');
        var tela = cortina(panel, {
            lado: -1,
            cabecera: [[0, '#0A1A4A'], [.4, '#03278A'], [.7, '#022DAA'], [1, '#022DAA']],
            boton: boton,
            filas: function () {
                return Array.prototype.filter.call(panel.querySelectorAll('.annual-heading, .ar-ring, .ar-list li, .summary-row, .summary-activity, .summary-pdf, .sl-heading, .sl-add'), function (el) {
                    var r = el.getBoundingClientRect();
                    return r.bottom > 0 && r.top < panel.offsetHeight;
                });
            }
        });
        new MutationObserver(function () {
            var si = panel.classList.contains('open');
            if (si === abierto) return;
            abierto = si;
            if (si && MQ.matches) panel.scrollTop = 0;
            tela.mover(si, true, !si, tela.ahora());
            // La dona empieza cuando la ola ya casi llegó: juntas se quitan cuadros.
            if (si && MQ.matches && window.playAnnualGauge) window.playAnnualGauge(480);
        }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }

    /* ========================================================
       HISTORIAL — panel derecho y gesto
       --------------------------------------------------------
       La portada acaba en los gráficos; el feed del día entra
       desde la derecha, deslizando sobre cualquier zona libre o
       con el botón del final de la portada.
       ======================================================== */
    function historial() {
        var panel = document.getElementById('mhist');
        var velo = document.getElementById('mhistOverlay');
        if (!panel || !velo) return;

        var flecha = document.getElementById('bnavHistory');
        var cerrar = document.getElementById('mhistClose');
        var disparador = null;

        var tela = cortina(panel, {
            lado: 1,
            cabecera: [[0, '#0C152F'], [.1, '#0F1C4A'], [.4, '#3C2B3F'], [.65, '#753B2D'], [1, '#B74D14']],
            boton: flecha,
            filas: function () {
                var alto = panel.offsetHeight, filas = [];
                panel.querySelectorAll('.day-card').forEach(function (dia) {
                    var r = dia.getBoundingClientRect();
                    if (filas.length > 13 || r.bottom < 0 || r.top > alto) return;
                    filas.push.apply(filas, dia.querySelectorAll('.day-head, .row-deposit, .exp-table > .row-expense, .exp-table > .row-group, .day-foot'));
                });
                return filas;
            },
            // Se deja para el final: recorrer toda la lista cortaría la salida.
            alCerrar: function () { panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true'); }
        });

        function abrir(si, desde) {
            if (si && !MQ.matches) return;
            var estaba = panel.classList.contains('is-open');
            var ahora = tela.ahora();
            panel.classList.toggle('is-open', si);
            velo.classList.toggle('is-open', si);
            if (si) { panel.removeAttribute('inert'); panel.setAttribute('aria-hidden', 'false'); }
            if (flecha) flecha.setAttribute('aria-expanded', String(si));
            document.body.classList.toggle('is-mhist-open', si);
            document.getElementById('bottomNav').toggleAttribute('inert', si);
            document.body.style.overflow = si ? 'hidden' : '';

            if (desde) {
                disparador = desde;
                if (cerrar) cerrar.focus({ preventScroll: true });
            } else if (!si && disparador) {
                if (MQ.matches) disparador.focus({ preventScroll: true });
                disparador = null;
            }
            if (si !== estaba || ahora.dedo) tela.mover(si, !!desde, estaba, ahora);
        }

        if (MQ.addEventListener) MQ.addEventListener('change', function (e) {
            if (!e.matches && panel.classList.contains('is-open')) abrir(false);
        });

        /* ---- El buscador de la cabecera ----
           No abre otra pantalla: el campo se despliega sobre la misma
           pastilla. Lo que escribe va al buscador que ya existe, así que
           filtra por el mismo camino de siempre y las dos cajas quedan
           diciendo lo mismo. */
        var bus = document.getElementById('mbus');
        var busInp = document.getElementById('mbusInput');
        var busBtn = document.getElementById('mbusBtn');
        var busCiclo = document.getElementById('mbusCiclo');
        var espejo = document.getElementById('mobileSearchInput');

        function buscar(texto) {
            if (!espejo) return;
            espejo.value = texto;
            espejo.dispatchEvent(new Event('input', { bubbles: true }));
        }

        if (bus && busInp && busBtn) {
            busBtn.addEventListener('click', function () {
                var abriendo = !bus.classList.contains('is-buscando');
                bus.classList.toggle('is-buscando', abriendo);
                busBtn.querySelector('.material-symbols-outlined').textContent = abriendo ? 'close' : 'search';
                busBtn.setAttribute('aria-label', abriendo ? 'Cerrar búsqueda' : 'Buscar');
                if (abriendo) {
                    busInp.focus();
                } else {
                    /* Al cerrar se limpia: dejar un filtro puesto y esconder
                       el texto que lo puso es la forma más rápida de que
                       alguien crea que perdió movimientos. */
                    busInp.value = '';
                    buscar('');
                }
            });
            busInp.addEventListener('input', function () { buscar(busInp.value); });
        }
        if (busCiclo) busCiclo.addEventListener('click', function () { openM('filterModal'); });

        if (flecha) flecha.addEventListener('click', function () { abrir(true, flecha); });
        if (new URLSearchParams(window.location.search).has('mhist') || window.location.hash === '#mhist') {
            setTimeout(function () { abrir(true); }, 400);
        }
        if (cerrar) cerrar.addEventListener('click', function () { abrir(false); });
        velo.addEventListener('click', function () { abrir(false); });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && panel.classList.contains('is-open') && !document.querySelector('.modal-bg.active')) abrir(false);
        });

        /* ---- El gesto ----
           El panel sigue al dedo mientras se arrastra, en vez de esperar a
           que se suelte para decidir. Eso es lo que hace que se sienta
           conectado: se ve cuánto llevas abierto y se puede echar atrás a
           mitad de camino.

           Al soltar manda la velocidad antes que la distancia: un lanzamiento
           corto pero rápido abre igual, que es lo que espera la mano. Si el
           dedo iba despacio, decide por dónde quedó: pasada la mitad, abre. */
        var x0 = 0, y0 = 0, t0 = 0;
        var eje = 0;          /* 0 sin decidir · 1 horizontal · -1 vertical */
        var activo = false;
        var partiaAbierto = false;

        function zonaLibre(destino) {
            if (!destino || !destino.closest) return true;
            /* Los carruseles ya usan el desplazamiento horizontal para lo
               suyo, y sobre un modal abierto no manda esta página. */
            return !destino.closest('.pm-deck--header, .charts-section, .modal-bg.active, .sidebar-left, #bottomNav');
        }

        function ancho() { return panel.offsetWidth || window.innerWidth || 1; }

        /* p: 0 = fuera de pantalla · 1 = del todo dentro */
        function arrastrar(p) {
            tela.arrastrar(p);
            velo.style.opacity = p.toFixed(3);
        }

        document.addEventListener('touchstart', function (e) {
            if (e.touches.length !== 1) { activo = false; return; }
            var t = e.touches[0];
            x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
            eje = 0;
            partiaAbierto = panel.classList.contains('is-open');
            activo = MQ.matches &&
                !document.querySelector('.modal-bg.active') &&
                !document.body.classList.contains('is-yei-open') &&
                zonaLibre(e.target);
        }, { passive: true });

        document.addEventListener('touchmove', function (e) {
            if (!activo) return;
            var t = e.touches[0];
            var dx = t.clientX - x0;
            var dy = t.clientY - y0;

            /* Primero se decide el eje y luego ya no se cambia: sin este
               bloqueo, un desplazamiento vertical con algo de temblor
               lateral empezaría a mover el panel a media lectura. */
            if (!eje) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                eje = Math.abs(dx) > Math.abs(dy) * 1.3 ? 1 : -1;
                if (eje !== 1) { activo = false; return; }
                /* Nada de arrastrar el panel hacia dentro si ya está dentro,
                   ni hacia fuera si ya está fuera: ese gesto no es para aquí. */
                if ((!partiaAbierto && dx > 0) || (partiaAbierto && dx < 0)) { activo = false; return; }
                tela.tomar(t.clientY);
                velo.classList.add('is-drag', 'is-open');
            }

            /* Con el eje ya bloqueado, el movimiento es nuestro: si no, el
               navegador seguiría desplazando la página por debajo. */
            if (e.cancelable) e.preventDefault();

            /* Cerrado, el dedo hacia la izquierda mete el panel; abierto,
               hacia la derecha lo saca. Un solo signo para los dos casos. */
            var p = (partiaAbierto ? 1 : 0) - dx / ancho();
            /* Banda elástica en los topes, para que no se sienta un muro */
            if (p > 1) p = 1 + (p - 1) * 0.18;
            else if (p < 0) p = p * 0.18;
            arrastrar(Math.max(-0.08, Math.min(1.08, p)));
        }, { passive: false });

        function soltar(e) {
            if (!activo) return;
            activo = false;
            if (eje !== 1) return;

            var t = e.changedTouches && e.changedTouches[0];
            if (!t) return;
            var dx = t.clientX - x0;
            var v = dx / Math.max(1, Date.now() - t0);   /* px por ms */
            var p = (partiaAbierto ? 1 : 0) - dx / ancho();

            /* El lanzamiento manda, pero pidiéndole también un mínimo de
               recorrido: si no, un roce rápido de 20px abriría el panel. */
            var quedaAbierto = (Math.abs(v) > 0.4 && Math.abs(dx) > 24) ? v < 0 : p > 0.5;

            /* abrir() lee dónde quedó el panel antes de soltar los estilos en
               línea: así viaja desde el dedo hasta su sitio, en vez de saltar. */
            velo.classList.remove('is-drag');
            void velo.offsetWidth;
            abrir(quedaAbierto);
            tela.soltar();
            velo.style.opacity = '';
        }

        document.addEventListener('touchend', soltar, { passive: true });
        document.addEventListener('touchcancel', soltar, { passive: true });

        /* Al volver a escritorio el feed se va del panel: dejarlo abierto
           sería dejar un cajón vacío tapando media pantalla. */
        if (MQ.addEventListener) MQ.addEventListener('change', function (e) { if (!e.matches) abrir(false); });
        else if (MQ.addListener) MQ.addListener(function (e) { if (!e.matches) abrir(false); });
    }

    /* ========================================================
       PERSONAL YEI — panel izquierdo
       --------------------------------------------------------
       El reverso del historial: entra deslizando de izquierda a
       derecha y se va hacia la izquierda, pegado al dedo.
       ======================================================== */
    function panelYei() {
        var panel = document.getElementById('yeiPanel');
        var velo = document.getElementById('yeiOverlay');
        var boton = document.getElementById('yeiOpen');
        var cerrar = document.getElementById('yeiClose');
        var barra = document.getElementById('bottomNav');
        if (!panel || !velo) return;
        var x0 = 0, y0 = 0, eje = 0, activo = false, abierto = false, rastro = [];
        var tela = cortina(panel, {
            lado: -1,
            cabecera: [[0, '#0A1A4A'], [.76, '#022EAB'], [1, '#022EAB']],
            // El azul sigue 200 px dentro de la zona que se desliza (.yeip-bd::before).
            alto: function () { return panel.children[0].offsetHeight + Math.max(0, 200 - panel.children[1].scrollTop); },
            boton: barra,
            filas: function () { return []; }
        });

        function abrir(si, desde) {
            if (si && !MQ.matches) return;
            var cambia = si !== abierto, ahora = tela.ahora();
            abierto = si;
            panel.classList.toggle('is-open', si);
            velo.classList.toggle('is-open', si);
            panel.toggleAttribute('inert', !si);
            panel.setAttribute('aria-hidden', String(!si));
            document.body.classList.toggle('is-yei-open', si);
            if (cambia || ahora.dedo) tela.mover(si, false, cambia ? !si : si, ahora);
            if (!cambia) return;
            barra.toggleAttribute('inert', si);
            document.body.style.overflow = si ? 'hidden' : '';
            if (si) {
                if (window.resetYeiPanel) window.resetYeiPanel();
                // Yei saluda al entrar.
                if (!REDUCIDO.matches) setTimeout(function () { if (abierto) document.getElementById('yeiReact').click(); }, 240);
                if (desde) cerrar.focus({ preventScroll: true });
            } else if (panel.contains(document.activeElement)) document.activeElement.blur();
        }

        boton.addEventListener('click', function () { abrir(true, boton); });
        cerrar.addEventListener('click', function () { abrir(false); });
        velo.addEventListener('click', function () { abrir(false); });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && abierto && !document.querySelector('.modal-bg.active')) abrir(false);
        });
        var alCambiar = function (e) { if (!e.matches && abierto) abrir(false); };
        if (MQ.addEventListener) MQ.addEventListener('change', alCambiar);
        else if (MQ.addListener) MQ.addListener(alCambiar);

        document.addEventListener('touchstart', function (e) {
            if (e.touches.length !== 1) { if (eje === 1) soltar(); activo = false; return; }
            var t = e.touches[0];
            x0 = t.clientX; y0 = t.clientY; eje = 0; rastro = [];
            activo = MQ.matches && !document.body.classList.contains('is-mhist-open')
                && !document.querySelector('.modal-bg.active, .sidebar-left.open')
                && !(e.target.closest && e.target.closest('.charts-section, #bottomNav, .mhist'));
        }, { passive: true });

        document.addEventListener('touchmove', function (e) {
            if (!activo) return;
            var t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
            if (!eje) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                eje = Math.abs(dx) > Math.abs(dy) * 1.3 ? 1 : -1;
                // Cerrado solo entra hacia la derecha; abierto solo sale hacia la izquierda.
                if (eje !== 1 || (abierto ? dx > 0 : dx < 0)) { eje = -1; activo = false; return; }
                tela.tomar(t.clientY);
                velo.classList.add('is-drag');
            }
            if (e.cancelable) e.preventDefault();
            rastro.push([Date.now(), t.clientX]);
            if (rastro.length > 6) rastro.shift();
            var p = Math.max(0, Math.min(1, (abierto ? 1 : 0) + dx / panel.offsetWidth));
            tela.arrastrar(p);
            velo.style.opacity = p.toFixed(3);
        }, { passive: false });

        function soltar(e) {
            if (!activo) return;
            activo = false;
            if (eje !== 1) return;
            eje = 0;
            var t = e && e.type === 'touchend' && e.changedTouches[0];
            var queda = abierto;
            if (t) {
                var dx = t.clientX - x0, ini = rastro[0];
                var v = ini ? (t.clientX - ini[1]) / Math.max(16, Date.now() - ini[0]) : 0;   /* px por ms, al final del gesto */
                // Manda el impulso; si el dedo iba despacio, basta un tercio del recorrido.
                queda = Math.abs(v) > 0.35 && Math.abs(dx) > 24 ? v > 0
                    : Math.abs(dx) / panel.offsetWidth > 1 / 3 ? !abierto : abierto;
            }
            velo.classList.remove('is-drag');
            void velo.offsetWidth;   // que el fondo parta de donde quedó el dedo
            abrir(queda);            // lee dónde quedó el panel antes de soltarlo
            tela.soltar();
            velo.style.opacity = '';
        }
        document.addEventListener('touchend', soltar, { passive: true });
        document.addEventListener('touchcancel', soltar, { passive: true });
    }

    /* ========================================================
       VENTANAS — arrastrar hacia abajo para cerrar
       --------------------------------------------------------
       La ventana va pegada al dedo mientras baja y el velo se
       aclara con ella: al soltar, o se marcha o vuelve a su sitio.
       Si el contenido está desplazado, bajar es leer, no cerrar.
       ======================================================== */
    function hojaArrastrable(fondo) {
        var hoja = fondo.querySelector('.modal');
        if (!hoja) return;
        var y0 = 0, x0 = 0, dy = 0;
        var rapidez = 0, tMov = 0;   /* px por ms, en el último tramo */
        var eje = 0;          /* 0 sin decidir · 1 bajar · -1 otra cosa */
        var activo = false, teclado = false, velo = null, finArrastre = 0;

        function arribaDelTodo(el) {
            for (; el && el !== fondo; el = el.parentElement) {
                if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) return false;
            }
            return true;
        }
        function mover(y) {
            hoja.style.transform = 'translateY(' + y + 'px)';
            if (velo) fondo.style.backgroundColor = 'rgba(' + velo.slice(0, 3).join(',') + ',' + (velo[3] * (1 - 0.85 * Math.min(1, y / (hoja.offsetHeight || 400)))).toFixed(3) + ')';
        }
        function limpiar() {
            [hoja, fondo].forEach(function (el) { el.classList.remove('is-drag'); });
            hoja.style.transform = '';
            fondo.style.backgroundColor = '';
        }
        function deslizar(desde, hasta) {
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            hoja.animate([{ transform: 'translateY(' + desde + 'px)' }, { transform: 'translateY(' + hasta + 'px)' }],
                { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' });
        }

        hoja.addEventListener('touchstart', function (e) {
            activo = MQ.matches && e.touches.length === 1 && arribaDelTodo(e.target);
            if (!activo) { if (eje === 1) limpiar(); eje = 0; return; }
            y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; tMov = e.timeStamp;
            eje = dy = rapidez = 0;
            /* Con el teclado abierto, bajar solo lo guarda: no se pierde lo escrito. */
            teclado = !!window.visualViewport && window.innerHeight - window.visualViewport.height > 120;
        }, { passive: true });

        hoja.addEventListener('touchmove', function (e) {
            if (!activo) return;
            var y = e.touches[0].clientY - y0, x = Math.abs(e.touches[0].clientX - x0);
            if (!eje) {
                /* iOS decide en el primer movimiento si desplaza y rebota: hay que
                   frenarlo ya, aunque todavía no se mueva la ventana. */
                if (y > 0 && y > x && e.cancelable) e.preventDefault();
                if (Math.abs(y) < 8 && x < 8) return;
                eje = y > x * 1.3 ? 1 : -1;
                if (eje !== 1) { activo = false; return; }
                if (!teclado) {
                    velo = (getComputedStyle(fondo).backgroundColor.match(/[\d.]+/g) || []).map(Number);
                    velo = velo.length === 4 ? velo : null;
                    [hoja, fondo].forEach(function (el) { el.classList.add('is-drag'); });
                }
            }
            if (e.cancelable) e.preventDefault();
            y = Math.max(0, y);
            rapidez = rapidez * 0.3 + (y - dy) / Math.max(1, e.timeStamp - tMov) * 0.7;
            dy = y; tMov = e.timeStamp;
            if (!teclado) mover(dy);
        }, { passive: false });

        function soltar(e) {
            if (!activo || eje !== 1) { activo = false; return; }
            activo = false; eje = 0;
            finArrastre = Date.now();
            if (teclado) {
                if (dy > 30 && hoja.contains(document.activeElement)) document.activeElement.blur();
                return;
            }
            if (e.timeStamp - tMov > 90) rapidez = 0;
            var cierra = e.type === 'touchend' && (dy > 110 ? rapidez > -0.2 : dy > 30 && rapidez > 0.45);
            var alto = window.innerHeight - hoja.getBoundingClientRect().top + dy;
            limpiar();
            if (cierra) {
                /* Se cierra con su propio botón, que ya sabe qué limpiar. Si está
                   apagado (por ejemplo, mientras guarda), la ventana vuelve. */
                var x = Array.prototype.find.call(fondo.querySelectorAll('.vd-x, .scan-close, .dep-x, .modal-x, [data-close], [aria-label^="Cerrar"]'),
                    function (boton) { return boton.offsetParent; });
                if (x) x.click();
            }
            deslizar(dy, fondo.classList.contains('active') ? 0 : alto);
        }
        hoja.addEventListener('touchend', soltar, { passive: true });
        hoja.addEventListener('touchcancel', soltar, { passive: true });
        /* El toque que arrastró no debe pulsar además lo que tenía debajo. */
        hoja.addEventListener('click', function (e) {
            if (e.isTrusted && Date.now() - finArrastre < 350) { e.preventDefault(); e.stopPropagation(); }
        }, true);
    }

    /* ========================================================
       JALAR PARA ACTUALIZAR
       --------------------------------------------------------
       Arriba del todo, bajar el dedo estira la portada y deja ver la
       M de la app: su barra naranja sube con el dedo, como al abrir.
       Al soltar, window.refreshApp (app.js) trae lo último.
       ======================================================== */
    function jalarParaActualizar() {
        var centro = document.querySelector('.center');
        if (!centro || !window.refreshApp) return;
        var META = 66;        /* px que hay que bajar para que actualice */
        var FIJO = 60;        /* px que queda abierto mientras actualiza */

        var caja = document.createElement('div');
        caja.className = 'ptr';
        caja.innerHTML = '<div class="ptr-in"><span class="ptr-ic" aria-hidden="true">' +
            '<svg class="ptr-ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18"/><circle class="ptr-arc" cx="20" cy="20" r="18" pathLength="100"/></svg>' +
            '<svg class="ptr-m" viewBox="214 252 596 520"><defs>' +
            '<mask id="ptrGap" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><rect x="668" y="222" width="172" height="600" rx="86"/></mask>' +
            '<clipPath id="ptrClip"><path d="M698 100H810V716A56 56 0 0 1 698 716Z"/></clipPath></defs>' +
            '<path mask="url(#ptrGap)" d="M270 716V436L474 612 700 406" fill="none" stroke="#fff" stroke-width="112" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<g clip-path="url(#ptrClip)"><rect class="ptr-bar" x="698" y="252" width="112" height="620" rx="56" fill="#FF7A2B"/></g></svg>' +
            '<svg class="ptr-ok" viewBox="0 0 24 24"><path pathLength="1" d="m6 12.5 4 4L18 8"/></svg>' +
            '<svg class="ptr-no" viewBox="0 0 24 24"><path d="M12 6.5v7M12 17v.1"/></svg>' +
            '</span><span class="ptr-tx" role="status"></span></div>';
        document.body.insertBefore(caja, document.body.firstChild);
        var dentro = caja.firstChild, texto = caja.querySelector('.ptr-tx');
        var arco = caja.querySelector('.ptr-arc'), palo = caja.querySelector('.ptr-bar');
        var x0 = 0, y0 = 0, d = 0, eje = 0, activo = false, listo = false, ocupado = false;

        function decir(t) { if (texto.textContent !== t) texto.textContent = t; }
        function estado(e) { caja.dataset.state = e; }
        function poner(y) {
            d = y;
            centro.style.transform = y ? 'translateY(' + y.toFixed(1) + 'px)' : '';
            var p = Math.min(1, y / META);
            dentro.style.transform = 'translateY(' + (y / 2).toFixed(1) + 'px) translateY(-50%) scale(' + (0.7 + 0.3 * p).toFixed(3) + ')';
            dentro.style.opacity = Math.max(0, (p - 0.3) / 0.7).toFixed(3);
            return p;
        }
        /* Suave: la misma curva para la portada y el indicador. */
        function llevar(y) {
            [centro, dentro].forEach(function (el) { el.classList.add('ptr-suave'); });
            void centro.offsetWidth;
            poner(y);
            setTimeout(function () {
                [centro, dentro].forEach(function (el) { el.classList.remove('ptr-suave'); });
            }, REDUCIDO.matches ? 0 : 380);
        }
        function cerrar() {
            llevar(0);
            setTimeout(function () { if (!ocupado && !activo) { estado(''); decir(''); } }, 380);
        }
        function enReposo() {
            return MQ.matches && !ocupado && window.scrollY <= 0
                && !document.querySelector('.modal-bg.active, .sidebar-left.open')
                && !document.body.matches('.is-mhist-open, .is-yei-open');
        }
        function sinDesplazar(el) {
            if (el.closest && el.closest('#bottomNav')) return false;
            for (; el && el !== document.body; el = el.parentElement) if (el.scrollTop > 0) return false;
            return true;
        }

        document.addEventListener('touchstart', function (e) {
            if (activo && eje === 1) { activo = false; cerrar(); return; }
            activo = e.touches.length === 1 && enReposo() && sinDesplazar(e.target);
            eje = 0; listo = false;
            if (activo) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }
        }, { passive: true });

        document.addEventListener('touchmove', function (e) {
            if (!activo) return;
            var y = e.touches[0].clientY - y0, x = Math.abs(e.touches[0].clientX - x0);
            if (!eje) {
                /* iOS decide en el primer movimiento si rebota: hay que frenarlo ya. */
                if (y > 0 && y > x && e.cancelable) e.preventDefault();
                if (Math.abs(y) < 8 && x < 8) return;
                eje = y > x * 1.3 && e.cancelable ? 1 : -1;
                if (eje !== 1) { activo = false; return; }
                y0 += 8; y -= 8;
                centro.classList.remove('ptr-suave'); dentro.classList.remove('ptr-suave');
                estado('pull');
            }
            if (e.cancelable) e.preventDefault();
            /* Cada vez cuesta más: se siente elástico y no pasa de 120 px. */
            var p = poner(120 * (1 - Math.exp(-Math.max(0, y) / 150)));
            arco.style.strokeDasharray = (p * 100).toFixed(1) + ' 100';
            palo.style.transform = 'translateY(' + ((1 - p) * 520).toFixed(0) + 'px)';
            if (listo !== (p === 1)) {
                listo = p === 1;
                estado(listo ? 'ready' : 'pull');
                if (listo && navigator.vibrate) navigator.vibrate(8);
            }
            decir(listo ? 'Suelta para actualizar' : 'Desliza para actualizar');
        }, { passive: false });

        function soltar(e) {
            if (!activo) return;
            activo = false;
            if (eje !== 1) return;
            if (!listo || e.type !== 'touchend') { cerrar(); return; }
            ocupado = true;
            arco.style.strokeDasharray = ''; palo.style.transform = '';
            estado('busy'); decir('Actualizando');
            llevar(FIJO);
            /* Un mínimo en pantalla: si responde al instante, no debe parpadear. */
            var minimo = new Promise(function (ok) { setTimeout(ok, 800); });
            Promise.all([window.refreshApp().catch(function () { return { ok: false, text: 'No se pudo actualizar' }; }), minimo]).then(function (r) {
                estado(r[0].ok ? 'done' : 'fail'); decir(r[0].text);
                setTimeout(function () { ocupado = false; cerrar(); }, r[0].ok ? 900 : 1700);
            });
        }
        document.addEventListener('touchend', soltar, { passive: true });
        document.addEventListener('touchcancel', soltar, { passive: true });
    }

    /* Lente de cristal: aparece bajo el dedo y lo sigue. Se puede apoyar en un
       botón, deslizar a otro y soltar ahí, como en las barras de iOS; soltar
       lejos de la barra no hace nada. */
    function lente(barra) {
        if (!barra) return;
        var gota = document.createElement('span');
        gota.className = 'bnav-lens';
        gota.setAttribute('aria-hidden', 'true');
        barra.appendChild(gota);
        var botones = Array.prototype.slice.call(barra.querySelectorAll('.bnav-btn'));
        var inicio = null, actual = null, dedo = null, omitir = 0;

        function apuntar(boton) {
            if (actual) actual.classList.remove('is-aim');
            actual = boton;
            barra.classList.toggle('is-held', !!boton);
            if (!boton) return;
            boton.classList.add('is-aim');
            barra.style.setProperty('--lens-x', boton.offsetLeft + 'px');
            barra.style.setProperty('--lens-w', boton.offsetWidth + 'px');
        }
        function soltar() { apuntar(null); inicio = dedo = null; }

        barra.addEventListener('pointerdown', function (e) {
            var boton = e.target.closest('.bnav-btn');
            if (!boton || dedo !== null || e.button > 0) return;
            dedo = e.pointerId;
            inicio = boton;
            // La primera vez aparece ya en su sitio, sin venir de otro botón.
            gota.style.transition = 'none';
            barra.style.setProperty('--lens-x', boton.offsetLeft + 'px');
            barra.style.setProperty('--lens-w', boton.offsetWidth + 'px');
            void gota.offsetWidth;
            gota.style.transition = '';
            barra.style.setProperty('--glint', (e.clientX - barra.getBoundingClientRect().left) + 'px');
            apuntar(boton);
        });
        // En window: con ratón el puntero puede soltarse fuera de la barra.
        window.addEventListener('pointermove', function (e) {
            if (e.pointerId !== dedo) return;
            var r = barra.getBoundingClientRect();
            barra.style.setProperty('--glint', (e.clientX - r.left) + 'px');
            var fuera = e.clientY < r.top - 44 || e.clientY > r.bottom + 44 || e.clientX < r.left - 20 || e.clientX > r.right + 20;
            var boton = fuera ? null : botones.reduce(function (cerca, b) {
                var c = b.getBoundingClientRect(), d = Math.abs(e.clientX - c.left - c.width / 2);
                return !cerca || d < cerca.d ? { b: b, d: d } : cerca;
            }, null).b;
            if (boton !== actual) apuntar(boton);
        }, { passive: true });
        window.addEventListener('pointerup', function (e) {
            if (e.pointerId !== dedo) return;
            var destino = actual, desde = inicio;
            soltar();
            if (destino === desde) return;   // toque normal: lo resuelve el click del navegador
            omitir = Date.now() + 400;
            if (destino) destino.click();
        });
        window.addEventListener('pointercancel', function (e) { if (e.pointerId === dedo) soltar(); });
        // Tras deslizar, el click que pueda llegar al botón de partida sobra.
        barra.addEventListener('click', function (e) {
            if (e.isTrusted && e.detail !== 0 && Date.now() < omitir) { e.preventDefault(); e.stopPropagation(); }
        }, true);
    }

    // These are actions, not pages: selection follows the open sheet.
    function navigationState() {
        var nav = document.getElementById('bottomNav');
        function animateIcon(event) {
            if (REDUCIDO.matches || event.button > 0) return;
            var button = event.target.closest('button');
            if (!button) return;
            var motions = {
                bnavMenu: ['rect', ['scale(1)', 'scale(.65)', 'scale(1)']],
                bnavHome: ['.bnav-bar', ['scaleY(1)', 'scaleY(.35)', 'scaleY(1)']],
                bnavScan: ['.scan-line', ['translateY(-5px)', 'translateY(5px)', 'translateY(0)']],
                bnavExpense: ['svg', ['rotate(0deg)', 'translateX(2px) rotate(-10deg)', 'rotate(0deg)']],
                bnavHistory: ['path', ['translateX(0)', 'translateX(3px)', 'translateX(0)']]
            };
            var motion = motions[button.id];
            if (!motion) return;
            button.querySelectorAll(motion[0]).forEach(function (part, index) {
                part.getAnimations().filter(function (a) { return a.id === 'nav-tap'; }).forEach(function (a) { a.cancel(); });
                part.animate({ transform: motion[1] }, { id: 'nav-tap', duration: 360, delay: index * 28, easing: 'ease-in-out' });
            });
        }
        nav.addEventListener('pointerdown', animateIcon);
        nav.addEventListener('click', function (event) { if (event.detail === 0) animateIcon(event); });
        lente(nav.querySelector('.bnav-actions'));
        var targets = { bnavMenu: 'sidebar',
            bnavExpense: 'expenseModal', bnavScan: 'scanModal' };
        Object.keys(targets).forEach(function (id) {
            var button = document.getElementById(id);
            var panel = document.getElementById(targets[id]);
            if (!button || !panel) return;
            button.type = 'button';
            button.setAttribute('aria-controls', panel.id);
            var update = function () {
                var open = panel.classList.contains(id === 'bnavMenu' ? 'open' : 'active');
                button.classList.toggle('is-selected', open);
                button.setAttribute('aria-expanded', String(open));
            };
            new MutationObserver(update).observe(panel, { attributes: true, attributeFilter: ['class'] });
            update();
        });
    }

    function init() {
        var shell = document.getElementById('mshell');
        if (!shell) return;

        registrar(document.querySelector('.header-actions'), document.getElementById('mshellActions'));
        registrar(document.querySelector('.bal-pill'), document.getElementById('mcardBal'));
        registrar(document.getElementById('dailyView'), document.getElementById('mhistBody'));
        /* Los accesos de la portada no repiten lógica: pulsan el botón de siempre. */
        document.querySelectorAll('[data-go]').forEach(function (boton) {
            boton.addEventListener('click', function () {
                var destino = document.getElementById(boton.dataset.go);
                if (destino) destino.click();
            });
        });
        var inicio = document.getElementById('bnavHome');
        if (inicio) inicio.addEventListener('click', function () {
            var suave = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
            window.scrollTo({ top: 0, behavior: suave ? 'smooth' : 'auto' });
        });

        var cs = document.getElementById('mcardSwap');
        if (cs) cs.addEventListener('click', function () { openM('filterModal'); });

        /* Ojo: tapar el saldo cuando alguien mira por encima del hombro.
           La preferencia se recuerda; si no, habría que taparlo otra vez en
           cada recarga, que es justo cuando molesta. */
        var caja = document.getElementById('mcardBal');
        var ojo = document.getElementById('mcardEye');
        if (caja && ojo) {
            var icono = ojo.querySelector('.material-symbols-outlined');
            var pintarOjo = function (oculto) {
                caja.classList.toggle('is-oculto', oculto);
                if (icono) icono.textContent = oculto ? 'visibility' : 'visibility_off';
                ojo.setAttribute('aria-label', oculto ? 'Mostrar saldo' : 'Ocultar saldo');
            };
            var guardado = false;
            try { guardado = localStorage.getItem('ct_saldo_oculto') === '1'; } catch (e) {}
            pintarOjo(guardado);
            ojo.addEventListener('click', function () {
                var oculto = !caja.classList.contains('is-oculto');
                pintarOjo(oculto);
                try { localStorage.setItem('ct_saldo_oculto', oculto ? '1' : '0'); } catch (e) {}
            });
        }

        /* Etiqueta de ciclo en la tarjeta: espeja el filtro de ciclos.
           app.js reconstruye ese <select> con innerHTML (sin disparar
           'change'), de ahí el observer además del listener. */
        var sel = document.getElementById('monthFilter');
        var chip = document.getElementById('mcardCycle');
        if (sel && chip) {
            var enBusca = document.getElementById('mbusCicloTxt');
            var pintarCiclo = function () {
                var o = sel.selectedOptions && sel.selectedOptions[0];
                var t = o ? o.textContent.trim() : '';
                t = t || 'Todos los ciclos';
                chip.textContent = t;
                /* La misma etiqueta manda en la cartera y en el buscador del
                   historial: dos sitios, una sola fuente. */
                if (enBusca) enBusca.textContent = t;
            };
            sel.addEventListener('change', pintarCiclo);
            new MutationObserver(pintarCiclo).observe(sel, { childList: true, subtree: true });
            pintarCiclo();
        }

        /* 6,5s: lo bastante lento como para leer una tarjeta entera
           antes de que pase a la siguiente. Los gráficos no giran solos:
           ahí el usuario está comparando, no ojeando. */
        historial();
        resumen();
        panelYei();
        jalarParaActualizar();
        /* El acceso ocupa toda la pantalla y no se arrastra. */
        document.querySelectorAll('.modal-bg:not(#loginModal)').forEach(hojaArrastrable);
        navigationState();

        carrusel(document.getElementById('payMethods'), 6500);
        carrusel(document.querySelector('.charts-section'), 0);

        aplicar(MQ.matches);
        /* addListener: Safari < 14 no tiene addEventListener en MediaQueryList */
        if (MQ.addEventListener) MQ.addEventListener('change', function (e) { aplicar(e.matches); });
        else if (MQ.addListener) MQ.addListener(function (e) { aplicar(e.matches); });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
