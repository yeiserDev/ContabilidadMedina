// ============================================================
// FAMILIAS DE MOVIMIENTO — reconoce de qué va un gasto por sus palabras
// clave y le asigna el icono y la escena animada de la cabecera del detalle.
// ============================================================
(function () {
    'use strict';

    var FAMILIAS = {
        "combustible": {
                "color": "#EA580C",
                "claves": [
                        "combustible",
                        "gasolina",
                        "petroleo",
                        "petróleo",
                        "diesel",
                        "gnv",
                        "glp",
                        "grifo",
                        "repsol",
                        "primax",
                        "pecsa",
                        "turing",
                        "tanqueo",
                        "tanque"
                ]
        },
        "comida": {
                "color": "#E11D48",
                "claves": [
                        "almuerzo",
                        "desayuno",
                        "cena",
                        "comida",
                        "menu",
                        "menú",
                        "restaurante",
                        "chifa",
                        "polleria",
                        "pollería",
                        "pollo",
                        "kfc",
                        "kentucky",
                        "bembos",
                        "mcdonald",
                        "burger",
                        "pizza",
                        "hamburguesa",
                        "chifa",
                        "ceviche",
                        "cebiche",
                        "tacos",
                        "snack",
                        "cafe",
                        "café",
                        "starbucks",
                        "gaseosa",
                        "postre",
                        "panaderia",
                        "panadería",
                        "comi",
                        "comer"
                ]
        },
        "viaje": {
                "color": "#0284C7",
                "claves": [
                        "viaje",
                        "pasaje",
                        "pasajes",
                        "peaje",
                        "peajes",
                        "ruta",
                        "hotel",
                        "hospedaje",
                        "transporte",
                        "bus",
                        "vuelo",
                        "aeropuerto",
                        "terminal",
                        "uber",
                        "taxi",
                        "indrive",
                        "didi",
                        "colectivo",
                        "viatico",
                        "viático",
                        "flete",
                        "mudanza"
                ]
        },
        "taller": {
                "color": "#2563EB",
                "claves": [
                        "taller",
                        "mecanico",
                        "mecánico",
                        "repuesto",
                        "repuestos",
                        "llanta",
                        "llantas",
                        "aceite",
                        "bateria",
                        "batería",
                        "freno",
                        "frenos",
                        "lavado",
                        "carwash",
                        "mantenimiento",
                        "afinamiento",
                        "polarizado",
                        "luna",
                        "lunas",
                        "parabrisas",
                        "faros",
                        "pintura",
                        "planchado",
                        "revision",
                        "revisión",
                        "soat",
                        "auto",
                        "camion",
                        "camión",
                        "moto"
                ]
        },
        "educacion": {
                "color": "#7C3AED",
                "claves": [
                        "universidad",
                        "pension",
                        "pensión",
                        "matricula",
                        "matrícula",
                        "colegio",
                        "instituto",
                        "nayli",
                        "curso",
                        "capacitacion",
                        "capacitación",
                        "taller educativo",
                        "libro",
                        "libros",
                        "cuaderno",
                        "utiles",
                        "útiles",
                        "estudio",
                        "estudios",
                        "clase",
                        "diplomado",
                        "examen",
                        "mensualidad",
                        "nay"
                ]
        },
        "salud": {
                "color": "#059669",
                "claves": [
                        "salud",
                        "farmacia",
                        "medicina",
                        "medicinas",
                        "pastilla",
                        "pastillas",
                        "inkafarma",
                        "mifarma",
                        "botica",
                        "doctor",
                        "medico",
                        "médico",
                        "clinica",
                        "clínica",
                        "hospital",
                        "consulta",
                        "analisis",
                        "análisis",
                        "receta",
                        "dentista",
                        "odontologia",
                        "odontología",
                        "lentes",
                        "optica",
                        "óptica"
                ]
        },
        "servicios": {
                "color": "#D97706",
                "claves": [
                        "luz",
                        "agua",
                        "internet",
                        "telefono",
                        "teléfono",
                        "celular",
                        "recibo",
                        "enel",
                        "sedapal",
                        "claro",
                        "movistar",
                        "entel",
                        "bitel",
                        "gas",
                        "calidda",
                        "cálidda",
                        "cable",
                        "netflix",
                        "spotify",
                        "servicios",
                        "alquiler",
                        "departamento",
                        "local"
                ]
        },
        "banco": {
                "color": "#4F46E5",
                "claves": [
                        "banco",
                        "bcp",
                        "bbva",
                        "interbank",
                        "scotiabank",
                        "comision",
                        "comisión",
                        "tarjeta",
                        "interes",
                        "interés",
                        "seguro",
                        "afp",
                        "itf",
                        "mantenimiento cuenta",
                        "abono",
                        "transferencia bancaria"
                ]
        },
        "multa": {
                "color": "#DC2626",
                "claves": [
                        "multa",
                        "papeleta",
                        "sat",
                        "sutran",
                        "infraccion",
                        "infracción",
                        "coima",
                        "deposito municipal",
                        "depósito municipal",
                        "tramite",
                        "trámite",
                        "notaria",
                        "notaría",
                        "sunarp",
                        "licencia",
                        "brevete"
                ]
        },
        "prestamo": {
                "color": "#0D9488",
                "claves": [
                        "prestamo",
                        "préstamo",
                        "prestado",
                        "devolucion",
                        "devolución",
                        "deuda",
                        "pago a",
                        "adelanto",
                        "presté",
                        "preste",
                        "devolucion dinero prestado"
                ]
        },
        "compras": {
                "color": "#EA580C",
                "claves": [
                        "compra",
                        "compras",
                        "supermercado",
                        "metro",
                        "plaza vea",
                        "tottus",
                        "wong",
                        "mercado",
                        "tienda",
                        "bodega",
                        "ropa",
                        "zapatillas",
                        "ferreteria",
                        "ferretería",
                        "sodimac",
                        "promart",
                        "maestro"
                ]
        },
        "ingreso": {
                "color": "#16A34A",
                "claves": [
                        "ingreso",
                        "sueldo",
                        "deposito",
                        "depósito",
                        "cobro",
                        "pago recibido",
                        "adelanto cobrado",
                        "venta",
                        "ganancia",
                        "honorarios"
                ]
        }
};

    function normalize(str) {
        return (str || '')
            .toString()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    }

    // Coincidencia por palabra entera (con plural), no por trozo de texto:
    // buscando el trozo, "gas" encontraba "Gastos Diarios" y lo daba por
    // un recibo de servicios.
    var PATRONES = {};
    function patron(clave) {
        if (!PATRONES[clave]) {
            var c = normalize(clave).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            PATRONES[clave] = new RegExp('(^|[^a-z0-9])' + c + '(s|es)?(?![a-z0-9])');
        }
        return PATRONES[clave];
    }

    function familia(texto) {
        var n = normalize(texto);
        if (!n) return null;
        for (var k in FAMILIAS) {
            var claves = FAMILIAS[k].claves;
            for (var i = 0; i < claves.length; i++) {
                if (patron(claves[i]).test(n)) return k;
            }
        }
        return null;
    }

    // El rubro manda; la descripción decide sólo cuando el rubro no dice
    // nada ("Gastos Diarios" + "Almuerzo" → comida).
    function familiaDe(rubro, descripcion) {
        return familia(rubro) || familia(descripcion);
    }

    // Icono (Material Symbols) de cada familia, para la ficha del rubro.
    var ICONOS = {
        combustible: 'local_gas_station',
        comida: 'restaurant',
        viaje: 'route',
        taller: 'build',
        educacion: 'school',
        salud: 'medical_services',
        servicios: 'bolt',
        banco: 'account_balance',
        multa: 'gavel',
        prestamo: 'handshake',
        compras: 'shopping_bag',
        ingreso: 'south_west'
    };

    var RED = /(^|[^a-z0-9])(internet|wifi|wi-fi|fibra|cable|netflix|spotify|claro|movistar|entel|bitel|telefono|celular)/;

    // Qué escena le toca: la familia, con dos matices — los ingresos tienen
    // la suya y, dentro de servicios, lo que va por red no es una bombilla.
    function claveDe(tipo, rubro, descripcion) {
        if (tipo === 'deposit') return 'ingreso';
        var clave = familiaDe(rubro, descripcion) || 'recibo';
        if (clave === 'servicios' && RED.test(normalize(rubro + ' ' + descripcion))) clave = 'internet';
        return clave;
    }

    window.iconoMovimiento = function (tipo, rubro, descripcion) {
        var clave = claveDe(tipo, rubro, descripcion);
        return clave === 'internet' ? 'wifi' : (ICONOS[clave] || 'receipt_long');
    };

    // ------------------------------------------------------------
    // ESCENAS — una ilustración de línea por familia, cada una con el
    // gesto que cuenta de qué va el gasto: el surtidor llena el tanque,
    // las cajas caen al carrito, el plato humea…
    // Todas comparten lienzo (128×100), grosor y dos tintas: blanco y el
    // color del rubro (clase .a = trazo, .af = relleno). El movimiento lo
    // ponen las clases vs-* de record-detail.css.
    // ------------------------------------------------------------
    var ESCENAS = {
        combustible:
            '<path class="dim" d="M8 84h112"/>' +
            // surtidor
            '<rect x="14" y="30" width="30" height="54" rx="4"/>' +
            '<rect class="a" x="19" y="36" width="20" height="13" rx="2"/>' +
            '<path class="a vs-blink" d="M23 42.5h3"/><path class="a vs-blink" style="--d:.25s" d="M28 42.5h3"/><path class="a vs-blink" style="--d:.5s" d="M33 42.5h3"/>' +
            '<path class="dim" d="M21 58h16M21 65h16M21 72h10"/>' +
            // manguera: el combustible corre hacia el tanque
            '<path class="dim" d="M44 58C62 58 56 18 78 18S101 22 101 31"/>' +
            '<path class="a vs-flow" d="M44 58C62 58 56 18 78 18S101 22 101 31"/>' +
            // tanque que se llena
            '<clipPath id="vsTanque"><rect x="86" y="36" width="30" height="48" rx="5"/></clipPath>' +
            '<g clip-path="url(#vsTanque)"><rect class="af vs-fill" x="86" y="36" width="30" height="48" opacity=".55"/></g>' +
            '<rect x="86" y="36" width="30" height="48" rx="5"/>' +
            '<path d="M96 36v-5h10v5"/>' +
            '<circle class="af vs-drop" cx="101" cy="40" r="2"/>' +
            '<path class="dim" d="M91 48h5M91 60h5M91 72h5"/>',

        compras:
            '<path class="dim" d="M8 86h112"/>' +
            '<path class="dim vs-speed" d="M4 46h12"/><path class="dim vs-speed" style="--d:.3s" d="M8 58h10"/><path class="dim vs-speed" style="--d:.6s" d="M2 70h12"/>' +
            // lo que cae al carrito
            '<rect class="a vs-dropin" x="46" y="40" width="15" height="24" rx="2"/>' +
            '<rect class="vs-dropin" style="--d:.5s" x="65" y="34" width="17" height="30" rx="2"/>' +
            '<path class="a vs-dropin" style="--d:.5s" d="M65 44h17"/>' +
            // carrito
            '<g class="vs-bob">' +
            '<path d="M18 26h10l11 40h48l8-28H33"/>' +
            '<path class="dim" d="M36 50h54M38 58h50"/>' +
            '</g>' +
            '<g class="vs-spin"><circle cx="46" cy="78" r="6"/><path d="M46 72v12M40 78h12"/></g>' +
            '<g class="vs-spin"><circle cx="80" cy="78" r="6"/><path d="M80 72v12M74 78h12"/></g>' +
            // etiqueta de precio
            '<g class="vs-swing" style="transform-origin:108px 12px"><path class="a" d="M108 12v8"/><path class="a" d="M100 24l8-5 8 5v16h-16z"/><circle class="af" cx="108" cy="27" r="1.6"/></g>',

        comida:
            '<path class="dim" d="M40 90h48"/>' +
            // vapor
            '<path class="a vs-rise" d="M50 42c-5-6 5-9 0-16"/>' +
            '<path class="a vs-rise" style="--d:.5s" d="M64 40c-5-7 5-10 0-18"/>' +
            '<path class="a vs-rise" style="--d:1s" d="M78 42c-5-6 5-9 0-16"/>' +
            // plato hondo
            '<path d="M26 54h76c0 18-14 30-38 30S26 72 26 54z"/>' +
            '<path class="dim" d="M34 62c6 9 16 14 30 14"/>' +
            // cubiertos
            '<g class="vs-swing" style="transform-origin:12px 86px;--giro:3deg"><path d="M12 30v56M7 30v12a5 5 0 0010 0V30"/></g>' +
            '<g class="vs-swing" style="transform-origin:116px 86px;--giro:-3deg"><path d="M116 86V28c-7 5-8 20-4 30h4"/></g>',

        viaje:
            // calles
            '<path class="dim" d="M8 34h50M70 62h52M40 8v30M88 54v40"/>' +
            // ruta
            '<path class="dim" stroke-dasharray="1 6" d="M22 80C46 80 36 50 60 50S80 26 104 30"/>' +
            '<path class="a vs-trace" pathLength="1" d="M22 80C46 80 36 50 60 50S80 26 104 30"/>' +
            // origen
            '<circle class="vs-ping" cx="22" cy="80" r="9"/><circle class="f" cx="22" cy="80" r="3.5"/>' +
            // destino
            '<g class="vs-bob"><path d="M104 32c-7-9-10-13-10-18a10 10 0 0120 0c0 5-3 9-10 18z"/><circle class="af" cx="104" cy="14" r="3.5"/></g>' +
            // el vehículo
            '<circle class="f vs-ride" r="4.5" style="offset-path:path(\'M22 80C46 80 36 50 60 50S80 26 104 30\')"/>',

        taller:
            '<path class="dim" d="M8 90h112"/>' +
            // engranajes que engranan
            '<g class="vs-spin" style="--t:7s"><circle cx="46" cy="52" r="25" stroke-width="7" stroke-dasharray="7.85 7.85" opacity=".9"/><circle cx="46" cy="52" r="20"/><circle class="a" cx="46" cy="52" r="7"/></g>' +
            '<g class="vs-spin vs-spin--r" style="--t:4.2s"><circle cx="88" cy="30" r="15" stroke-width="6" stroke-dasharray="5.89 5.89" opacity=".9"/><circle cx="88" cy="30" r="11"/><circle class="a" cx="88" cy="30" r="4"/></g>' +
            // llave
            '<g class="vs-swing" style="transform-origin:86px 84px;--giro:-14deg"><path class="a" d="M86 84l18-18"/><path class="a" d="M102 58a9 9 0 1012 12l-7-1-4-4z"/></g>',

        educacion:
            // birrete
            '<g class="vs-bob">' +
            '<path d="M64 22l46 18-46 18-46-18z"/>' +
            '<path d="M38 48v17c0 9 52 9 52 0V48"/>' +
            '<g class="vs-swing" style="transform-origin:110px 40px;--giro:9deg"><path class="a" d="M110 40v22"/><path class="a" d="M106 62h8v8h-8z"/></g>' +
            '</g>' +
            // libro
            '<path class="dim" d="M40 90c8-5 16-5 24 0 8-5 16-5 24 0"/>' +
            '<path class="a vs-twinkle" d="M20 18v8M16 22h8"/><path class="a vs-twinkle" style="--d:.8s" d="M104 76v8M100 80h8"/>',

        salud:
            '<path class="vs-beat" d="M64 86C18 58 28 16 64 38c36-22 46 20 0 48z"/>' +
            '<path class="dim" d="M6 56h116"/>' +
            '<path class="a vs-trace" pathLength="1" d="M6 56h36l7-16 10 34 8-26 5 8h50"/>' +
            '<path class="a vs-twinkle" d="M108 12v12M102 18h12"/>',

        servicios:
            // rayos de luz
            '<path class="a vs-blink" d="M64 6v8"/><path class="a vs-blink" style="--d:.2s" d="M30 20l6 6"/><path class="a vs-blink" style="--d:.4s" d="M98 20l-6 6"/><path class="a vs-blink" style="--d:.6s" d="M18 48h8"/><path class="a vs-blink" style="--d:.8s" d="M102 48h8"/>' +
            // bombilla
            '<path d="M64 22a24 24 0 0113 44v8H51v-8a24 24 0 0113-44z"/>' +
            '<path d="M53 81h22M57 88h14"/>' +
            '<path class="a vs-glow" d="M67 34l-9 15h11l-7 14"/>',

        internet:
            '<path class="dim" d="M8 90h112"/>' +
            // señal
            '<circle class="af" cx="64" cy="58" r="3"/>' +
            '<path class="a vs-wave" d="M55.5 49.5a12 12 0 0117 0"/>' +
            '<path class="a vs-wave" style="--d:.25s" d="M48.4 42.4a22 22 0 0131.2 0"/>' +
            '<path class="a vs-wave" style="--d:.5s" d="M41.4 35.4a32 32 0 0145.2 0"/>' +
            // router
            '<rect x="28" y="68" width="72" height="18" rx="5"/>' +
            '<path d="M38 68V54M90 68V54"/>' +
            '<circle class="af vs-blink" cx="40" cy="77" r="2"/><circle class="af vs-blink" style="--d:.3s" cx="48" cy="77" r="2"/><circle class="af vs-blink" style="--d:.6s" cx="56" cy="77" r="2"/>' +
            '<path class="dim" d="M72 77h18"/>',

        banco:
            // tarjeta
            '<g transform="rotate(-8 60 54)"><g class="vs-bob">' +
            '<rect x="16" y="28" width="80" height="52" rx="8"/>' +
            '<path class="dim" d="M16 42h80"/>' +
            '<rect class="a" x="26" y="52" width="14" height="11" rx="2.5"/>' +
            '<path class="dim" d="M26 71h8M38 71h8M50 71h8M62 71h8"/>' +
            '</g></g>' +
            // pago sin contacto
            '<path class="a vs-wave" d="M100 44a10 10 0 010 14"/>' +
            '<path class="a vs-wave" style="--d:.25s" d="M107 38a19 19 0 010 26"/>' +
            '<path class="a vs-wave" style="--d:.5s" d="M114 32a28 28 0 010 38"/>',

        multa:
            // documento
            '<rect x="24" y="12" width="60" height="78" rx="6"/>' +
            '<path class="dim" d="M34 26h30M34 36h40M34 46h22"/>' +
            // el sello cae y deja la marca
            '<circle class="a vs-seal" cx="62" cy="70" r="11"/><path class="a vs-seal" d="M57 70l4 4 7-8"/>' +
            '<g class="vs-stamp"><path d="M92 20h14v14h7v9H85v-9h7z"/><path class="a" d="M85 49h28"/></g>',

        prestamo:
            // quien presta y quien recibe
            '<circle cx="24" cy="54" r="8"/><path d="M8 84a16 14 0 0132 0"/>' +
            '<circle cx="104" cy="54" r="8"/><path d="M88 84a16 14 0 0132 0"/>' +
            // el dinero va de uno a otro
            '<path class="dim vs-flow" d="M30 40C46 12 82 12 98 40"/>' +
            '<g class="vs-ride vs-ride--slow" style="offset-path:path(\'M30 40C46 12 82 12 98 40\');offset-rotate:0deg"><circle class="a" r="8" fill="#171614"/><path class="a" d="M0-3.5v7M-2.5-1h5"/></g>' +
            '<path class="dim" d="M82 92H46m6-5l-6 5 6 5"/>',

        ingreso:
            '<path class="dim" d="M12 88h108"/>' +
            '<rect class="vs-grow" x="20" y="66" width="15" height="22" rx="2"/>' +
            '<rect class="vs-grow" style="--d:.15s" x="43" y="54" width="15" height="34" rx="2"/>' +
            '<rect class="vs-grow" style="--d:.3s" x="66" y="42" width="15" height="46" rx="2"/>' +
            '<rect class="a vs-grow" style="--d:.45s" x="89" y="28" width="15" height="60" rx="2"/>' +
            '<path class="a vs-trace" pathLength="1" d="M16 54l28-12 22-12 44-18"/>' +
            '<path class="a vs-twinkle" d="M98 10l12 2-4 11"/>',

        recibo:
            // el comprobante sale impreso
            '<path d="M36 12h56v74l-9.3-6-9.4 6-9.3-6-9.3 6-9.4-6-9.3 6z"/>' +
            '<path class="dim vs-trace" pathLength="1" d="M46 26h36"/>' +
            '<path class="dim vs-trace" style="--d:.3s" pathLength="1" d="M46 36h28"/>' +
            '<path class="dim vs-trace" style="--d:.6s" pathLength="1" d="M46 46h32"/>' +
            '<path class="a vs-trace" style="--d:.9s" pathLength="1" d="M46 60h36"/>' +
            '<circle class="a vs-seal" cx="100" cy="74" r="11" fill="#171614"/><path class="a vs-seal" d="M95 74l4 4 7-8"/>'
    };

    // Devuelve el SVG de la escena que le toca al movimiento.
    window.escenaMovimiento = function (tipo, rubro, descripcion) {
        var clave = claveDe(tipo, rubro, descripcion);
        return '<svg class="vs vs--' + clave + '" viewBox="0 0 128 100" aria-hidden="true">' + ESCENAS[clave] + '</svg>';
    };
    window.familiaMovimiento = familia;
})();
