import { supabase } from './supabaseClient.js?v=20261206';
import {
    obtenerDB,
    crearClienteDB, actualizarClienteDB, eliminarClienteDB,
    crearServicioDB, actualizarServicioDB, eliminarServicioDB,
    crearQuimicoDB, actualizarQuimicoDB, actualizarStockQuimicoDB, eliminarQuimicoDB,
    crearAgendaDB, asignarTecnicoAgendaDB, actualizarHoraAgendaDB,
    completarVisitaDB, actualizarPagoVisitaDB, eliminarAgendaDB,
    crearUsuarioDB, actualizarPerfilDB, eliminarUsuarioDB,
    consultarClientePorRutDB, enviarMensajePortalClienteDB,
    marcarMensajeAtendidoDB, eliminarMensajeClienteDB
} from './store.js?v=20261206';
import { calcularTributario, formatearCLP } from './iva.js?v=20261206';

let db = { clientes: [], servicios: [], quimicos: [], agenda: [], perfiles: [], mensajesClientes: [] };
let visitaActivaId = null;
let volumenPiscinaActiva = 0;
let clientePerfilActivoId = null;
let editandoPerfilCliente = false;
let usuarioActualId = null;
let usuarioActualEmail = null;
let perfilActivo = null;
let esAdmin = false;
let rutPortalActivo = '';
let portalDatosActuales = null;
let ordenPersonalizadoRuta = [];

const DIAS_SEMANA_MAP = {
    'Domingo': 0,
    'Lunes': 1,
    'Martes': 2,
    'Miércoles': 3,
    'Jueves': 4,
    'Viernes': 5,
    'Sábado': 6
};

const NOMBRES_DIAS_UP = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];

function formatearFechaLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function obtenerFechaHoyLocal() {
    return formatearFechaLocal(new Date());
}

function obtenerMesActualLocal() {
    return obtenerFechaHoyLocal().slice(0, 7);
}

function formatearFechaComprobante(fechaISO) {
    if (!fechaISO || !fechaISO.includes('-')) return fechaISO || '';
    const [anio, mes, dia] = fechaISO.split('-');
    return `${dia}/${mes}/${anio}`;
}

function formatearEncabezadoDiaAgenda(fechaISO) {
    if (!fechaISO || !fechaISO.includes('-')) return fechaISO || 'SIN FECHA';
    const [anio, mes, dia] = fechaISO.split('-').map(Number);
    const fechaObj = new Date(anio, mes - 1, dia);
    const nombreDia = NOMBRES_DIAS_UP[fechaObj.getDay()] || '';
    const dd = String(dia).padStart(2, '0');
    const mm = String(mes).padStart(2, '0');
    return `${nombreDia} ${dd}/${mm}`;
}

function obtenerProximaFechaParaDia(nombreDia) {
    if (!nombreDia || !(nombreDia in DIAS_SEMANA_MAP)) {
        return obtenerFechaHoyLocal();
    }
    const objetivo = DIAS_SEMANA_MAP[nombreDia];
    const fecha = new Date();
    const actual = fecha.getDay();
    const diff = (objetivo - actual + 7) % 7;
    fecha.setDate(fecha.getDate() + diff);
    return formatearFechaLocal(fecha);
}

function obtenerProximasFechasSemanales(nombreDia, cantidadSemanas = 4) {
    if (!nombreDia || !(nombreDia in DIAS_SEMANA_MAP)) return [];
    const primeraISO = obtenerProximaFechaParaDia(nombreDia);
    const [anio, mes, dia] = primeraISO.split('-').map(Number);
    const fechas = [];

    for (let i = 0; i < cantidadSemanas; i++) {
        const d = new Date(anio, mes - 1, dia + (i * 7));
        fechas.push(formatearFechaLocal(d));
    }
    return fechas;
}

async function sincronizarAgendaDiasFijos(cantidadSemanas = 4) {
    if (!db.clientes.length || !db.servicios.length) return false;

    const servicioBase = db.servicios.find(s =>
        (s.nombre || '').toLowerCase().includes('mantenc')
    ) || db.servicios[0];

    const existentes = new Set(
        db.agenda.map(a => `${a.clienteId}__${a.fecha}`)
    );

    let seCrearonCitas = false;

    for (const cli of db.clientes) {
        if (!cli.diaMantencion || !(cli.diaMantencion in DIAS_SEMANA_MAP)) continue;

        const fechasObjetivo = obtenerProximasFechasSemanales(cli.diaMantencion, cantidadSemanas);
        for (const fechaISO of fechasObjetivo) {
            const clave = `${cli.id}__${fechaISO}`;
            if (existentes.has(clave)) continue;

            await crearAgendaDB({
                fecha: fechaISO,
                hora: '10:00',
                clienteId: cli.id,
                servicioId: servicioBase.id
            });
            existentes.add(clave);
            seCrearonCitas = true;
        }
    }

    return seCrearonCitas;
}

function calcularMargenProducto(costoNeto, ventaNeto) {
    const costo = Number(costoNeto) || 0;
    const venta = Number(ventaNeto) || 0;
    const ganancia = venta - costo;
    const porcentaje = venta > 0 ? Math.round((ganancia / venta) * 100) : 0;
    return { costo, venta, ganancia, porcentaje };
}

window.alCambiarClienteAgenda = () => {
    const cliId = document.getElementById('ag-cliente').value;
    const cli = db.clientes.find(c => c.id === cliId);
    if (cli && cli.diaMantencion) {
        document.getElementById('ag-fecha').value = obtenerProximaFechaParaDia(cli.diaMantencion);
    }
};

async function verificarSesion() {
    const { data: { session } } = await supabase.auth.getSession();
    const pantallaLogin = document.getElementById('pantalla-login');
    const appAdmin = document.getElementById('app-admin-contenedor');
    const portalCliente = document.getElementById('vista-portal-cliente');

    if (session) {
        usuarioActualId = session.user.id;
        usuarioActualEmail = (session.user.email || '').toLowerCase();
        pantallaLogin.classList.add('hidden');
        portalCliente.classList.add('hidden');
        appAdmin.classList.remove('hidden');
        await recargarDatos();
    } else {
        usuarioActualId = null;
        usuarioActualEmail = null;
        perfilActivo = null;
        appAdmin.classList.remove('hidden');
        portalCliente.classList.add('hidden');
        pantallaLogin.classList.remove('hidden');
    }
}

document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-pass').value;
    const errEl = document.getElementById('login-error');

    btn.disabled = true;
    btn.textContent = 'Ingresando...';
    errEl.classList.add('hidden');

    try {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
            errEl.textContent = error.message;
            errEl.classList.remove('hidden');
        } else {
            await verificarSesion();
        }
    } catch (err) {
        errEl.textContent = 'Error de conexión con Supabase: ' + err.message;
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Ingresar';
    }
});

window.cerrarSesion = async () => {
    await supabase.auth.signOut();
    await verificarSesion();
};

window.alternarModoAcceso = (modo) => {
    const esCliente = modo === 'cliente';
    document.getElementById('bloque-acceso-equipo').classList.toggle('hidden', esCliente);
    document.getElementById('bloque-acceso-cliente').classList.toggle('hidden', !esCliente);

    const tabEquipo = document.getElementById('tab-login-equipo');
    const tabCliente = document.getElementById('tab-login-cliente');
    tabEquipo.classList.toggle('bg-sky-600', !esCliente);
    tabEquipo.classList.toggle('text-white', !esCliente);
    tabEquipo.classList.toggle('text-slate-600', esCliente);

    tabCliente.classList.toggle('bg-emerald-600', esCliente);
    tabCliente.classList.toggle('text-white', esCliente);
    tabCliente.classList.toggle('text-slate-600', !esCliente);
};

window.salirPortalCliente = () => {
    rutPortalActivo = '';
    portalDatosActuales = null;
    document.getElementById('vista-portal-cliente').classList.add('hidden');
    document.getElementById('app-admin-contenedor').classList.remove('hidden');
    document.getElementById('pantalla-login').classList.remove('hidden');
    document.getElementById('portal-rut').value = '';
};

window.solicitarContactoClienteWA = (nombreCliente, rutCliente, telAdmin) => {
    const telefono = normalizarTelefonoChile(telAdmin);
    if (telefono.length < 11) {
        alert('Aún no hay un teléfono de contacto configurado por el administrador.');
        return;
    }
    const texto = `Hola, soy *${nombreCliente}* (RUT: ${rutCliente}). Revisé mi ficha en AquaGestión y me gustaría solicitar contacto.`;
    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(texto)}`, '_blank');
};

async function cargarVistaPortalCliente(rut) {
    const res = await consultarClientePorRutDB(rut);
    if (!res || !res.ok) return res;

    rutPortalActivo = rut;
    portalDatosActuales = res;
    const c = res.cliente;
    const visitas = res.visitas || [];
    const mensajes = res.mensajes || [];
    const admin = res.contactoAdmin || {};
    const nombreSeguro = (c.nombre || '').replace(/'/g, "\\'");

    document.getElementById('contenido-portal-cliente').innerHTML = `
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
            <div>
                <h2 class="font-bold text-lg text-slate-900">${c.nombre}</h2>
                <p class="text-xs text-slate-500">RUT: ${c.rut} • ${c.direccion}</p>
                <p class="text-xs text-sky-700 font-medium mt-1">Piscina: ${c.volumenM3} m³ • ${c.revestimiento} • Filtro ${c.filtro}</p>
            </div>
            <button type="button" onclick="solicitarContactoClienteWA('${nombreSeguro}', '${c.rut}', '${admin.telefono || ''}')"
                class="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shrink-0">
                Contactar por WhatsApp
            </button>
        </div>

        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <h3 class="font-bold text-slate-800 text-sm">Enviar Solicitud o Mensaje Interno</h3>
            <p class="text-xs text-slate-500">Escribe una solicitud (ej. visita de emergencia, agua turbia, consulta de pago) y quedará registrada para el administrador.</p>
            <form id="form-mensaje-interno-cliente" onsubmit="enviarMensajeInternoDesdePortal(event)" class="flex flex-col sm:flex-row gap-2">
                <input type="text" id="input-mensaje-portal" placeholder="Escribe tu mensaje aquí..." required class="flex-1 border rounded-lg px-3 py-2 text-sm">
                <button type="submit" id="btn-enviar-msg-portal" class="bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium px-4 py-2 rounded-lg shrink-0">
                    Enviar Mensaje
                </button>
            </form>
            ${mensajes.length ? `
                <div class="pt-2 space-y-2 border-t">
                    <div class="text-xs font-semibold text-slate-600">Historial de mensajes enviados:</div>
                    ${mensajes.map(m => `
                        <div class="flex items-center justify-between text-xs bg-slate-50 p-2.5 rounded-lg border">
                            <div>
                                <span class="text-slate-800 font-medium">${m.mensaje}</span>
                                <span class="text-slate-400 ml-2">${m.fecha || ''}</span>
                            </div>
                            <span class="px-2 py-0.5 rounded-full font-semibold ${m.estado === 'Atendido' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
                                ${m.estado}
                            </span>
                        </div>
                    `).join('')}
                </div>
            ` : ''}
        </div>

        <div class="space-y-3">
            <h3 class="font-bold text-slate-800 text-sm">Visitas Programadas, Pagos e Historial Técnico</h3>
            ${!visitas.length ? '<p class="bg-white p-4 rounded-xl border text-xs text-slate-500">Aún no hay visitas registradas.</p>' : visitas.map((v, idx) => `
                <div class="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="text-xs font-bold px-2 py-0.5 rounded-full ${v.estado === 'Completado' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">${v.estado}</span>
                            ${v.estado === 'Completado' ? `
                                <span class="text-xs font-bold px-2 py-0.5 rounded-full ${v.estadoPago === 'Pagado' ? 'bg-sky-100 text-sky-700' : 'bg-rose-100 text-rose-700'}">
                                    ${v.estadoPago === 'Pagado' ? `Pagado${v.metodoPago ? ` (${v.metodoPago})` : ''}` : 'Pago Pendiente'}
                                </span>
                            ` : ''}
                        </div>
                        <span class="text-xs font-semibold text-slate-600">${v.fecha} • ${v.hora} hrs</span>
                    </div>
                    <div class="font-semibold text-sm text-slate-900">${v.servicio}</div>
                    ${v.estado === 'Completado' ? `
                        <div class="text-xs text-slate-600">
                            Cloro Libre: <strong>${v.cloro}</strong> | Cloro Total: <strong>${v.cloroTotal || '-'}</strong> | pH: <strong>${v.ph}</strong> |
                            Alcalinidad: <strong>${v.alcalinidad || '-'}</strong> | Carbonatos: <strong>${v.carbonatos || '-'}</strong>
                        </div>
                        <div class="text-xs italic text-slate-500">${v.notas || ''}</div>
                        <div class="pt-2 border-t flex flex-wrap gap-2">
                            <button type="button" onclick="accionComprobantePortal(${idx}, 'descargar')"
                                class="bg-sky-600 hover:bg-sky-700 text-white text-xs px-3 py-1.5 rounded-lg font-medium">
                                Descargar Comprobante
                            </button>
                            <button type="button" onclick="accionComprobantePortal(${idx}, 'imprimir')"
                                class="bg-slate-700 hover:bg-slate-800 text-white text-xs px-3 py-1.5 rounded-lg font-medium">
                                Imprimir
                            </button>
                            <button type="button" onclick="accionComprobantePortal(${idx}, 'whatsapp')"
                                class="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-1.5 rounded-lg font-medium">
                                Enviar por WhatsApp
                            </button>
                        </div>
                    ` : '<div class="text-xs text-slate-500">Visita agendada próxima</div>'}
                </div>
            `).join('')}
        </div>
    `;

    return res;
}

window.enviarMensajeInternoDesdePortal = async (e) => {
    e.preventDefault();
    if (!rutPortalActivo) return;
    const input = document.getElementById('input-mensaje-portal');
    const btn = document.getElementById('btn-enviar-msg-portal');
    const texto = input.value.trim();
    if (!texto) return;

    btn.disabled = true;
    btn.textContent = 'Enviando...';
    try {
        const res = await enviarMensajePortalClienteDB(rutPortalActivo, texto);
        if (res && res.ok) {
            await cargarVistaPortalCliente(rutPortalActivo);
        } else {
            alert((res && res.mensaje) || 'No se pudo enviar el mensaje.');
        }
    } catch (err) {
        alert('Error al enviar mensaje: ' + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Enviar Mensaje';
        }
    }
};

document.getElementById('form-portal-cliente').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-consultar-rut');
    const errEl = document.getElementById('portal-error');
    const rut = document.getElementById('portal-rut').value.trim();

    btn.disabled = true;
    btn.textContent = 'Buscando...';
    errEl.classList.add('hidden');

    try {
        const res = await cargarVistaPortalCliente(rut);
        if (!res || !res.ok) {
            errEl.textContent = (res && res.mensaje) || 'No se encontraron datos para ese RUT.';
            errEl.classList.remove('hidden');
            return;
        }
        document.getElementById('pantalla-login').classList.add('hidden');
        document.getElementById('app-admin-contenedor').classList.add('hidden');
        document.getElementById('vista-portal-cliente').classList.remove('hidden');
    } catch (err) {
        errEl.textContent = 'Error al consultar: ' + err.message;
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Consultar mis datos';
    }
});

async function recargarDatos() {
    try {
        db = await obtenerDB();
        const huboNuevas = await sincronizarAgendaDiasFijos(4);
        if (huboNuevas) {
            db = await obtenerDB();
        }

        // 1. Buscar perfil en los datos cargados por store.js
        perfilActivo = (db.perfiles || []).find(
            p => p.id === usuarioActualId || (p.email || '').trim().toLowerCase() === usuarioActualEmail
        ) || null;

        // 2. Respaldo directo a Supabase si db.perfiles llegó vacío o sin el usuario actual
        if (!perfilActivo && usuarioActualId) {
            const { data: perfilDirecto, error: errPerfil } = await supabase
                .from('perfiles')
                .select('*')
                .eq('id', usuarioActualId)
                .maybeSingle();

            if (errPerfil) {
                console.warn('Aviso al consultar perfil directo en Supabase:', errPerfil.message);
            } else if (perfilDirecto) {
                perfilActivo = perfilDirecto;
                if (!Array.isArray(db.perfiles)) db.perfiles = [];
                db.perfiles.push(perfilDirecto);
            }
        }

        // 3. Verificar rol normalizado en tabla perfiles o en user_metadata / app_metadata de Auth
        const { data: { user } } = await supabase.auth.getUser();
        const rolTabla = (perfilActivo?.rol || '').trim().toLowerCase();
        const rolMetadata = (user?.user_metadata?.rol || user?.app_metadata?.rol || '').trim().toLowerCase();

        esAdmin = rolTabla === 'admin' || rolMetadata === 'admin';

        // 4. Actualizar interfaz según permisos
        const navUsuarios = document.getElementById('nav-usuarios');
        const badgeRol = document.getElementById('badge-rol');

        if (navUsuarios) navUsuarios.classList.toggle('hidden', !esAdmin);
        if (badgeRol) {
            badgeRol.textContent = esAdmin ? 'Admin' : 'Técnico';
            badgeRol.classList.toggle('bg-purple-100', esAdmin);
            badgeRol.classList.toggle('text-purple-700', esAdmin);
            badgeRol.classList.toggle('bg-slate-100', !esAdmin);
            badgeRol.classList.toggle('text-slate-600', !esAdmin);
        }

        renderizarTodo();
    } catch (err) {
        console.error('Error crítico al recargar datos de sesión:', err);
        alert('Ocurrió un problema al cargar los datos de tu cuenta. Revisa tu conexión e intenta nuevamente.');
    }
}

const secciones = ['home', 'agenda', 'clientes', 'perfil-cliente', 'servicios', 'quimicos', 'historial', 'usuarios'];

window.cambiarVista = (vista) => {
    if (vista !== 'perfil-cliente') {
        clientePerfilActivoId = null;
        editandoPerfilCliente = false;
    }
    const navActivo = vista === 'perfil-cliente' ? 'clientes' : vista;
    secciones.forEach(s => {
        const secEl = document.getElementById(`vista-${s}`);
        if (secEl) secEl.classList.toggle('hidden', s !== vista);
        const btn = document.getElementById(`nav-${s}`);
        if (btn) {
            btn.classList.toggle('bg-sky-600', s === navActivo);
            btn.classList.toggle('text-white', s === navActivo);
            btn.classList.toggle('text-slate-600', s !== navActivo);
        }
    });
    renderizarTodo();
};

function normalizarTelefonoChile(telefono) {
    let limpio = (telefono || '').replace(/\D/g, '');
    if (limpio.length === 9 && limpio.startsWith('9')) limpio = '56' + limpio;
    else if (limpio.length === 8) limpio = '569' + limpio;
    return limpio;
}

function clasificarInsumoParaComprobante(nombreInsumo, cantidad, unidad) {
    const nombreNorm = (nombreInsumo || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const cantTexto = `${cantidad} ${unidad}${Number(cantidad) === 1 ? '' : 's'}`;

    if (nombreNorm.includes('tableta') || nombreNorm.includes('pastilla') || nombreNorm.includes('triple')) {
        return { campo: 'tabletaCloro', texto: cantTexto };
    }
    if (nombreNorm.includes('cloro')) {
        return { campo: 'cloroGranulado', texto: cantTexto };
    }
    if (nombreNorm.includes('ph') || nombreNorm.includes('bicarbonato') || nombreNorm.includes('acido') || nombreNorm.includes('soda')) {
        return { campo: 'reguladorPh', texto: `${cantTexto} (${nombreInsumo})` };
    }
    if (nombreNorm.includes('alguicida') || nombreNorm.includes('algicida')) {
        return { campo: 'alguicida', texto: cantTexto };
    }
    if (nombreNorm.includes('decantador') || nombreNorm.includes('floculante') || nombreNorm.includes('clarificador')) {
        return { campo: 'decantador', texto: cantTexto };
    }
    return { campo: 'otros', texto: `${cantTexto} ${nombreInsumo}` };
}

function construirCanvasComprobante({
    clienteNombre,
    clienteDireccion,
    fechaISO,
    servicioNombre,
    cloroLibre,
    cloroTotal,
    ph,
    insumosDetallados = [],
    insumosIncluidos = false
}) {
    const resumenDosis = {
        cloroGranulado: [],
        tabletaCloro: [],
        reguladorPh: [],
        alguicida: [],
        decantador: [],
        otros: []
    };

    insumosDetallados.forEach(ins => {
        if (!ins || Number(ins.cantidad) <= 0) return;
        const clasif = clasificarInsumoParaComprobante(ins.nombre, ins.cantidad, ins.unidad || 'unidad');
        resumenDosis[clasif.campo].push(clasif.texto);
    });

    const tieneInsumos = insumosDetallados.some(ins => Number(ins.cantidad) > 0);
    const checkEntregado = tieneInsumos && !insumosIncluidos;
    const checkCliente = insumosIncluidos || !tieneInsumos;

    const canvas = document.createElement('canvas');
    const escala = 2;
    const ancho = 980;
    const alto = 310;
    canvas.width = ancho * escala;
    canvas.height = alto * escala;

    const ctx = canvas.getContext('2d');
    ctx.scale(escala, escala);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ancho, alto);

    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;

    const dibujarTextoSubrayado = (texto, x, y, fuente) => {
        ctx.font = fuente;
        ctx.fillText(texto, x, y);
        const anchoTxt = ctx.measureText(texto).width;
        ctx.beginPath();
        ctx.moveTo(x, y + 2);
        ctx.lineTo(x + anchoTxt, y + 2);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.lineWidth = 1.2;
    };

    const dibujarLineaDato = (x1, x2, y, valor = '', centrado = false) => {
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();

        if (valor) {
            ctx.font = '15px Arial, sans-serif';
            if (centrado) {
                const w = ctx.measureText(valor).width;
                ctx.fillText(valor, x1 + Math.max(4, (x2 - x1 - w) / 2), y - 4);
            } else {
                ctx.fillText(valor, x1 + 8, y - 4);
            }
        }
    };

    dibujarTextoSubrayado('COMPROBANTE MANTENCIÓN PISCINA', 280, 30, 'bold 16px Arial, sans-serif');

    ctx.font = '15px Arial, sans-serif';
    const filasCabecera = [
        { label: 'Cliente', valor: (clienteNombre || '').toUpperCase(), y: 52 },
        { label: 'Dirección', valor: (clienteDireccion || '').toUpperCase(), y: 74 },
        { label: 'Fecha', valor: formatearFechaComprobante(fechaISO), y: 96 }
    ];

    filasCabecera.forEach(f => {
        ctx.fillText(f.label, 86, f.y);
        ctx.fillText(':', 262, f.y);
        dibujarLineaDato(280, 945, f.y + 2, f.valor, true);
    });

    dibujarTextoSubrayado('DOSIS SEMANAL PRODUCTOS', 345, 134, 'bold 15px Arial, sans-serif');

    ctx.font = '15px Arial, sans-serif';
    ctx.fillText('Entregado', 96, 168);
    ctx.fillText('Cliente', 108, 190);

    ctx.strokeRect(302, 152, 34, 22);
    ctx.strokeRect(302, 174, 34, 22);

    ctx.font = 'bold 15px Arial, sans-serif';
    if (checkEntregado) ctx.fillText('X', 314, 168);
    if (checkCliente) ctx.fillText('X', 314, 190);

    ctx.font = '15px Arial, sans-serif';
    const medCloro = cloroTotal && cloroTotal !== cloroLibre
        ? `L: ${cloroLibre || '-'} / T: ${cloroTotal}`
        : (cloroLibre || '-');

    ctx.fillText('Med. química Cloro', 440, 168);
    ctx.fillText(':', 642, 168);
    dibujarLineaDato(660, 945, 170, medCloro, false);

    ctx.fillText('Med. química PH', 448, 190);
    ctx.fillText(':', 642, 190);
    dibujarLineaDato(660, 945, 192, ph || '-', false);

    const filasProductos = [
        {
            y: 214,
            izqLabel: 'Cloro Granulado',
            izqValor: resumenDosis.cloroGranulado.join(', '),
            derLabel: 'Tableta cloro',
            derValor: resumenDosis.tabletaCloro.join(', ')
        },
        {
            y: 236,
            izqLabel: 'Regulador PH',
            izqValor: resumenDosis.reguladorPh.join(', '),
            derLabel: 'Alguicida',
            derValor: resumenDosis.alguicida.join(', ')
        },
        {
            y: 258,
            izqLabel: 'Decantador',
            izqValor: resumenDosis.decantador.join(', '),
            derLabel: 'Otros',
            derValor: resumenDosis.otros.join(', ')
        }
    ];

    filasProductos.forEach(fp => {
        ctx.fillText(fp.izqLabel, 48, fp.y);
        ctx.fillText(':', 262, fp.y);
        dibujarLineaDato(280, 468, fp.y + 2, fp.izqValor, false);

        ctx.fillText(fp.derLabel, 512, fp.y);
        ctx.fillText(':', 642, fp.y);
        dibujarLineaDato(660, 945, fp.y + 2, fp.derValor, false);
    });

    ctx.font = '11px Arial, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(`AquaGestión • Servicio: ${servicioNombre || 'Mantención de Piscina'}`, 48, 290);

    const nombreArchivoCliente = (clienteNombre || 'Cliente')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_');

    return {
        canvas,
        dataUrl: canvas.toDataURL('image/png'),
        nombreArchivo: `Comprobante_${nombreArchivoCliente}_${fechaISO || 'visita'}.png`
    };
}

function imprimirComprobanteDataUrl(dataUrl, titulo = 'Comprobante Mantención Piscina') {
    const ventana = window.open('', '_blank', 'width=1050,height=480');
    if (!ventana) {
        alert('Por favor permite las ventanas emergentes para imprimir el comprobante.');
        return;
    }
    ventana.document.write(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <title>${titulo}</title>
            <style>
                @page { size: landscape; margin: 10mm; }
                body { margin: 0; padding: 16px; display: flex; justify-content: center; align-items: flex-start; background: #fff; }
                img { max-width: 100%; height: auto; border: 1px solid #e2e8f0; }
            </style>
        </head>
        <body>
            <img src="${dataUrl}" onload="setTimeout(() => { window.print(); window.close(); }, 150);" />
        </body>
        </html>
    `);
    ventana.document.close();
}

async function compartirComprobanteWhatsApp(canvas, nombreArchivo, telefonoDestino, textoFallback) {
    const telLimpio = normalizarTelefonoChile(telefonoDestino);

    try {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (blob && navigator.canShare) {
            const archivo = new File([blob], nombreArchivo, { type: 'image/png' });
            if (navigator.canShare({ files: [archivo] })) {
                await navigator.share({
                    files: [archivo],
                    title: 'Comprobante Mantención Piscina',
                    text: textoFallback
                });
                return;
            }
        }
    } catch (err) {
        if (err && err.name === 'AbortError') return;
    }

    const enlace = document.createElement('a');
    enlace.download = nombreArchivo;
    enlace.href = canvas.toDataURL('image/png');
    enlace.click();

    if (telLimpio.length >= 11) {
        window.open(`https://wa.me/${telLimpio}?text=${encodeURIComponent(textoFallback)}`, '_blank');
    } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(textoFallback)}`, '_blank');
    }
}

function obtenerPayloadComprobanteAdmin(id) {
    const item = db.agenda.find(a => a.id === id);
    if (!item) return null;
    const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: '', direccion: '', telefono: '' };
    const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: 'Mantención de Piscina' };
    const costos = calcularTotalVisita(item);

    const insumosDetallados = (item.insumosUsados || []).map(u => {
        const q = db.quimicos.find(itemQ => itemQ.id === u.quimicoId);
        return q ? { nombre: q.nombre, cantidad: u.cantidad, unidad: q.unidad } : null;
    }).filter(Boolean);

    const comp = construirCanvasComprobante({
        clienteNombre: cli.nombre,
        clienteDireccion: cli.direccion,
        fechaISO: item.fecha,
        servicioNombre: srv.nombre,
        cloroLibre: item.cloro,
        cloroTotal: item.cloroTotal,
        ph: item.ph,
        insumosDetallados,
        insumosIncluidos: costos.insumosIncluidos
    });

    const textoWA = `Hola *${cli.nombre}*, te compartimos tu *Comprobante de Mantención de Piscina* del *${formatearFechaComprobante(item.fecha)}*:\n` +
        `• Cloro: ${item.cloro || '-'} | pH: ${item.ph || '-'}\n` +
        `• Productos: ${formatearInsumosTexto(item.insumosUsados)}\n` +
        `(Adjunto comprobante descargado — *AquaGestión*)`;

    return { comp, cli, textoWA };
}

window.generarComprobanteVisita = (id) => {
    const datos = obtenerPayloadComprobanteAdmin(id);
    if (!datos) return;
    const enlace = document.createElement('a');
    enlace.download = datos.comp.nombreArchivo;
    enlace.href = datos.comp.dataUrl;
    enlace.click();
};

window.imprimirComprobanteVisita = (id) => {
    const datos = obtenerPayloadComprobanteAdmin(id);
    if (!datos) return;
    imprimirComprobanteDataUrl(datos.comp.dataUrl, datos.comp.nombreArchivo);
};

window.enviarComprobanteWhatsAppAdmin = async (id) => {
    const datos = obtenerPayloadComprobanteAdmin(id);
    if (!datos) return;
    await compartirComprobanteWhatsApp(
        datos.comp.canvas,
        datos.comp.nombreArchivo,
        datos.cli.telefono,
        datos.textoWA
    );
};

window.accionComprobantePortal = async (indiceVisita, accion) => {
    if (!portalDatosActuales || !portalDatosActuales.visitas) return;
    const v = portalDatosActuales.visitas[indiceVisita];
    const c = portalDatosActuales.cliente || {};
    const admin = portalDatosActuales.contactoAdmin || {};
    if (!v) return;

    const insumosDetallados = Array.isArray(v.insumosDetallados)
        ? v.insumosDetallados
        : (Array.isArray(v.insumosUsados)
            ? v.insumosUsados.map(u => {
                const q = db.quimicos.find(itemQ => itemQ.id === u.quimicoId);
                return {
                    nombre: u.nombre || (q ? q.nombre : 'Insumo'),
                    cantidad: u.cantidad,
                    unidad: u.unidad || (q ? q.unidad : 'unidad')
                };
            })
            : []);

    const comp = construirCanvasComprobante({
        clienteNombre: c.nombre,
        clienteDireccion: c.direccion,
        fechaISO: v.fecha,
        servicioNombre: v.servicio,
        cloroLibre: v.cloro,
        cloroTotal: v.cloroTotal,
        ph: v.ph,
        insumosDetallados,
        insumosIncluidos: Boolean(v.insumosIncluidos)
    });

    if (accion === 'descargar') {
        const enlace = document.createElement('a');
        enlace.download = comp.nombreArchivo;
        enlace.href = comp.dataUrl;
        enlace.click();
    } else if (accion === 'imprimir') {
        imprimirComprobanteDataUrl(comp.dataUrl, comp.nombreArchivo);
    } else if (accion === 'whatsapp') {
        const textoWA = `Comprobante de Mantención de Piscina — *${c.nombre}* (${formatearFechaComprobante(v.fecha)})\n` +
            `• Servicio: ${v.servicio}\n` +
            `• Cloro: ${v.cloro || '-'} | pH: ${v.ph || '-'}`;
        await compartirComprobanteWhatsApp(
            comp.canvas,
            comp.nombreArchivo,
            admin.telefono || '',
            textoWA
        );
    }
};

window.enviarWhatsAppVisita = (id) => {
    const item = db.agenda.find(a => a.id === id);
    if (!item) return;
    const cli = db.clientes.find(c => c.id === item.clienteId);
    if (!cli) return;

    const telefono = normalizarTelefonoChile(cli.telefono);
    if (telefono.length < 11) {
        alert('El cliente no tiene un número de teléfono válido registrado.');
        return;
    }

    const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: 'Mantención de Piscina', valorNeto: 0 };
    const firmaContacto = perfilActivo
        ? `${perfilActivo.nombre}${perfilActivo.telefono ? ` (${perfilActivo.telefono})` : ''}`
        : 'AquaGestión';
    let mensaje = '';

    if (item.estado === 'Completado') {
        const insumosTxt = formatearInsumosTexto(item.insumosUsados);
        mensaje = `Hola *${cli.nombre}*, te enviamos el reporte técnico de tu visita de hoy (${formatearFechaComprobante(item.fecha)}):\n\n` +
                  `• *Servicio:* ${srv.nombre}\n` +
                  `• *Cloro Libre:* ${item.cloro || '-'} | *Cloro Total:* ${item.cloroTotal || '-'}\n` +
                  `• *Nivel pH:* ${item.ph || '-'}\n` +
                  `• *Alcalinidad:* ${item.alcalinidad || '-'} | *Carbonatos:* ${item.carbonatos || '-'}\n` +
                  `• *Insumos aplicados:* ${insumosTxt}\n` +
                  `• *Observaciones:* ${item.notas}\n\n` +
                  `Saludos, *${firmaContacto}* — *AquaGestión*.`;
    } else {
        mensaje = `Hola *${cli.nombre}*, te recordamos tu visita de mantención de piscina programada:\n\n` +
                  `• *Fecha:* ${formatearFechaComprobante(item.fecha)}\n` +
                  `• *Hora:* ${item.hora} hrs\n` +
                  `• *Servicio:* ${srv.nombre}\n` +
                  `• *Dirección:* ${cli.direccion}\n\n` +
                  `Por favor confírmanos disponibilidad de acceso. Saludos, *${firmaContacto}* — *AquaGestión*.`;
    }

    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`, '_blank');
};

window.enviarAvisoEnCaminoWA = (id) => {
    const item = db.agenda.find(a => a.id === id);
    if (!item) return;
    const cli = db.clientes.find(c => c.id === item.clienteId);
    if (!cli) return;

    const telefono = normalizarTelefonoChile(cli.telefono);
    if (telefono.length < 11) {
        alert('El cliente no tiene un número de teléfono válido registrado.');
        return;
    }

    const firmaContacto = perfilActivo ? perfilActivo.nombre : 'AquaGestión';
    const mensaje = `Hola *${cli.nombre}*, te aviso que voy en camino a tu domicilio (${cli.direccion}) para realizar la mantención de tu piscina. Llego en unos 15 a 20 minutos. Saludos, *${firmaContacto}* — *AquaGestión*.`;
    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`, '_blank');
};

function calcularTotalVisita(item) {
    const cli = db.clientes.find(c => c.id === item.clienteId);
    const srv = db.servicios.find(s => s.id === item.servicioId) || { valorNeto: 0 };
    const tieneCobroGuardado = item.valorServicioNeto !== null && item.valorServicioNeto !== undefined;
    const tieneTarifaCliente = cli && Number(cli.valorMantencionNeto) > 0;
    const netoServicio = tieneCobroGuardado
        ? Number(item.valorServicioNeto)
        : (tieneTarifaCliente ? Number(cli.valorMantencionNeto) : Number(srv.valorNeto));

    const debeCobrarInsumos = item.cobrarInsumos !== null && item.cobrarInsumos !== undefined
        ? Boolean(item.cobrarInsumos)
        : !(cli && cli.quimicosIncluidos);

    const netoInsumosBruto = (item.insumosUsados || []).reduce((acc, u) => {
        const q = db.quimicos.find(itemQ => itemQ.id === u.quimicoId);
        return acc + (q ? q.valorNeto * u.cantidad : 0);
    }, 0);

    const netoInsumos = debeCobrarInsumos ? netoInsumosBruto : 0;

    return {
        netoServicio,
        esTarifaPersonalizada: Boolean(tieneCobroGuardado || tieneTarifaCliente),
        netoInsumos,
        insumosIncluidos: !debeCobrarInsumos,
        ...calcularTributario(netoServicio + netoInsumos, false)
    };
}

window.cambiarEstadoPagoRapido = async (id, estadoActual) => {
    if (estadoActual === 'Pagado') {
        if (!confirm('¿Marcar esta visita nuevamente como Pendiente de pago?')) return;
        await actualizarPagoVisitaDB(id, 'Pendiente', '');
    } else {
        const metodo = prompt('Ingresa el medio de pago (Transferencia, Efectivo o Tarjeta):', 'Transferencia');
        if (metodo === null) return;
        await actualizarPagoVisitaDB(id, 'Pagado', metodo.trim() || 'Transferencia');
    }
    await recargarDatos();
};

window.cambiarTecnicoVisita = async (id, tecnicoId) => {
    await asignarTecnicoAgendaDB(id, tecnicoId);
    await recargarDatos();
};

function obtenerCitasRutaHoy() {
    const fechaHoy = obtenerFechaHoyLocal();
    const selectFiltro = document.getElementById('filtro-ruta-tecnico');
    const filtroTecId = esAdmin
        ? (selectFiltro ? selectFiltro.value : '')
        : (usuarioActualId || '');

    let citas = db.agenda.filter(item => item.fecha === fechaHoy);
    if (filtroTecId) {
        citas = citas.filter(item => item.tecnicoId === filtroTecId);
    }

    citas.sort((a, b) => {
        const idxA = ordenPersonalizadoRuta.indexOf(a.id);
        const idxB = ordenPersonalizadoRuta.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return (a.hora || '').localeCompare(b.hora || '');
    });

    return citas;
}

window.moverParadaRuta = (id, direccion) => {
    const citas = obtenerCitasRutaHoy();
    const ids = citas.map(c => c.id);
    const pos = ids.indexOf(id);
    if (pos === -1) return;
    const nuevaPos = pos + direccion;
    if (nuevaPos < 0 || nuevaPos >= ids.length) return;

    [ids[pos], ids[nuevaPos]] = [ids[nuevaPos], ids[pos]];
    ordenPersonalizadoRuta = ids;
    renderizarHome();
};

window.cambiarHoraRapidaVisita = async (id, horaActual) => {
    const nueva = prompt('Nueva hora estimada para esta parada (HH:MM):', horaActual || '10:00');
    if (!nueva || !/^\d{2}:\d{2}$/.test(nueva.trim())) return;
    await actualizarHoraAgendaDB(id, nueva.trim());
    await recargarDatos();
};

function crearTarjetaVisitaHTML(item, mostrarDireccion = false, infoRuta = null) {
    const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: 'Desconocido', tipoDocumento: '-', direccion: '', piscina: { volumenM3: 0 } };
    const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: 'Servicio', valorNeto: 0 };
    const tec = db.perfiles.find(p => p.id === item.tecnicoId);
    const costos = calcularTotalVisita(item);
    const esCompletado = item.estado === 'Completado';
    const esPagado = item.estadoPago === 'Pagado';

    const dirEncoded = encodeURIComponent(`${cli.direccion || ''}, Chile`);
    const urlWaze = `https://waze.com/ul?q=${dirEncoded}&navigate=yes`;
    const urlMaps = `https://www.google.com/maps/search/?api=1&query=${dirEncoded}`;

    const selectorTecnicoHTML = esAdmin && db.perfiles.length ? `
        <select onchange="cambiarTecnicoVisita('${item.id}', this.value)" title="Asignar técnico a esta parada"
            class="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-slate-50 text-slate-700 font-medium">
            <option value="">Sin técnico</option>
            ${db.perfiles.map(p => `<option value="${p.id}" ${item.tecnicoId === p.id ? 'selected' : ''}>${p.nombre}</option>`).join('')}
        </select>
    ` : (tec ? `<span class="text-xs bg-indigo-50 text-indigo-700 font-semibold px-2 py-0.5 rounded-full">Técnico: ${tec.nombre}</span>` : '');

    return `
        <div class="bg-white p-4 rounded-xl border ${esCompletado ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'} shadow-sm flex flex-col lg:flex-row justify-between gap-4">
            <div class="flex gap-3 items-start">
                ${infoRuta ? `
                    <div class="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                        <span class="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${esCompletado ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white'}">
                            ${infoRuta.numero}
                        </span>
                        <button type="button" onclick="moverParadaRuta('${item.id}', -1)" ${infoRuta.esPrimera ? 'disabled' : ''}
                            title="Subir parada en ruta"
                            class="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30">▲</button>
                        <button type="button" onclick="moverParadaRuta('${item.id}', 1)" ${infoRuta.esUltima ? 'disabled' : ''}
                            title="Bajar parada en ruta"
                            class="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30">▼</button>
                    </div>
                ` : ''}

                <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-xs font-bold px-2.5 py-0.5 rounded-full ${esCompletado ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
                            ${item.estado}
                        </span>
                        ${esCompletado ? `
                            <button type="button" onclick="cambiarEstadoPagoRapido('${item.id}', '${item.estadoPago}')"
                                title="Haz clic para cambiar el estado de pago"
                                class="text-xs font-bold px-2.5 py-0.5 rounded-full cursor-pointer ${esPagado ? 'bg-sky-100 text-sky-700 hover:bg-sky-200' : 'bg-rose-100 text-rose-700 hover:bg-rose-200'}">
                                ${esPagado ? `Pagado${item.metodoPago ? ` (${item.metodoPago})` : ''}` : 'Pago Pendiente'}
                            </button>
                        ` : ''}
                        <button type="button" onclick="cambiarHoraRapidaVisita('${item.id}', '${item.hora}')" title="Clic para ajustar hora"
                            class="text-sm font-semibold text-slate-700 hover:text-sky-600 underline decoration-dotted">
                            ${infoRuta ? `${item.hora} hrs` : `${item.fecha} • ${item.hora} hrs`}
                        </button>
                        ${selectorTecnicoHTML}
                    </div>

                    <div class="flex flex-wrap items-center gap-2">
                        <h4 class="font-bold text-slate-900">${cli.nombre}</h4>
                        ${cli.id && !clientePerfilActivoId ? `<button type="button" onclick="abrirPerfilCliente('${cli.id}')" class="text-xs text-sky-600 hover:underline font-medium">Ver perfil</button>` : ''}
                        ${cli.piscina ? `<span class="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-medium">${cli.piscina.volumenM3} m³ • ${cli.piscina.filtro}</span>` : ''}
                    </div>

                    <p class="text-sm text-slate-600">
                        ${srv.nombre}${mostrarDireccion && cli.direccion ? ` — <span class="font-medium text-slate-700">${cli.direccion}</span>` : ''}
                    </p>

                    ${mostrarDireccion && cli.direccion ? `
                        <div class="flex flex-wrap items-center gap-2 pt-1">
                            <a href="${urlWaze}" target="_blank" rel="noopener"
                                class="inline-flex items-center gap-1 text-xs font-semibold bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 px-2.5 py-1 rounded-lg">
                                Waze
                            </a>
                            <a href="${urlMaps}" target="_blank" rel="noopener"
                                class="inline-flex items-center gap-1 text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 px-2.5 py-1 rounded-lg">
                                Google Maps
                            </a>
                            ${!esCompletado ? `
                                <button type="button" onclick="enviarAvisoEnCaminoWA('${item.id}')"
                                    class="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-lg">
                                    Voy en camino WA
                                </button>
                            ` : ''}
                        </div>
                    ` : ''}

                    <p class="text-xs text-slate-500 pt-0.5">
                        Servicio${costos.esTarifaPersonalizada ? ' (personalizado)' : ''}: ${formatearCLP(costos.netoServicio)} +
                        Insumos: ${costos.insumosIncluidos ? '<span class="text-emerald-700 font-semibold">Incluidos ($0)</span>' : formatearCLP(costos.netoInsumos)} |
                        Ret. 15,4%: ${formatearCLP(costos.iva)} | <strong>Bruto: ${formatearCLP(costos.total)}</strong> (${cli.tipoDocumento})
                    </p>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 self-start lg:self-center">
                ${!esCompletado ? `
                    <button onclick="enviarWhatsAppVisita('${item.id}')" class="bg-green-50 hover:bg-green-100 text-green-700 border border-green-300 text-xs px-3 py-2 rounded-lg font-medium">
                        Recordatorio WA
                    </button>
                    <button onclick="abrirModalVisita('${item.id}')" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3.5 py-2 rounded-lg font-semibold">
                        Registrar Visita
                    </button>
                    <button onclick="eliminarVisita('${item.id}')" class="text-xs text-red-600 hover:underline px-2 py-2">
                        Eliminar
                    </button>
                ` : `
                    <div class="text-xs text-right text-slate-600 bg-slate-50 p-2.5 rounded-lg border max-w-sm">
                        <div>Cloro L/T: <strong>${item.cloro || '-'} / ${item.cloroTotal || '-'}</strong> | pH: <strong>${item.ph || '-'}</strong></div>
                        <div>Alc.: <strong>${item.alcalinidad || '-'}</strong> | Carb.: <strong>${item.carbonatos || '-'}</strong></div>
                        <div class="text-sky-700 font-medium mt-0.5">${formatearInsumosTexto(item.insumosUsados)}</div>
                        <div class="italic text-slate-500 mt-0.5">${item.notas}</div>
                    </div>
                    <button onclick="generarComprobanteVisita('${item.id}')" class="bg-sky-600 hover:bg-sky-700 text-white text-xs px-3 py-2 rounded-lg font-medium">
                        Comprobante PNG
                    </button>
                    <button onclick="imprimirComprobanteVisita('${item.id}')" class="bg-slate-700 hover:bg-slate-800 text-white text-xs px-3 py-2 rounded-lg font-medium">
                        Imprimir
                    </button>
                    <button onclick="enviarComprobanteWhatsAppAdmin('${item.id}')" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3 py-2 rounded-lg font-medium">
                        Comprobante WA
                    </button>
                    <button onclick="abrirModalVisita('${item.id}')" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-3 py-2 rounded-lg font-medium">
                        Editar
                    </button>
                    <button onclick="enviarWhatsAppVisita('${item.id}')" class="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-2 rounded-lg font-medium">
                        Reporte Texto WA
                    </button>
                `}
            </div>
        </div>
    `;
}

window.atenderMensajeCliente = async (id) => {
    await marcarMensajeAtendidoDB(id);
    await recargarDatos();
};

window.borrarMensajeCliente = async (id) => {
    if (!confirm('¿Eliminar este mensaje de cliente?')) return;
    await eliminarMensajeClienteDB(id);
    await recargarDatos();
};

function renderizarMensajesPortalEnHome() {
    const pendientes = db.mensajesClientes.filter(m => m.estado !== 'Atendido');
    const badgeNav = document.getElementById('badge-mensajes-hoy');
    const bloque = document.getElementById('bloque-mensajes-portal');

    if (pendientes.length > 0) {
        badgeNav.textContent = pendientes.length;
        badgeNav.classList.remove('hidden');
    } else {
        badgeNav.classList.add('hidden');
    }

    if (!db.mensajesClientes.length) {
        bloque.classList.add('hidden');
        return;
    }

    bloque.classList.remove('hidden');
    document.getElementById('contador-mensajes-pendientes').textContent = `${pendientes.length} pendientes`;
    document.getElementById('lista-mensajes-portal').innerHTML = db.mensajesClientes.slice(0, 8).map(m => {
        const cli = db.clientes.find(c => c.id === m.clienteId) || { nombre: 'Cliente', rut: '-', telefono: '' };
        const esAtendido = m.estado === 'Atendido';
        return `
            <div class="bg-white p-3 rounded-lg border border-amber-200 flex flex-col sm:flex-row justify-between gap-2 items-start sm:items-center text-xs">
                <div>
                    <div class="flex items-center gap-2">
                        <span class="font-bold text-slate-900">${cli.nombre}</span>
                        <span class="text-slate-500">(${cli.rut})</span>
                        <span class="px-2 py-0.5 rounded-full font-semibold ${esAtendido ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}">
                            ${m.estado}
                        </span>
                    </div>
                    <p class="text-slate-700 mt-1">${m.mensaje}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    ${!esAtendido ? `
                        <button onclick="atenderMensajeCliente('${m.id}')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded font-medium">
                            Marcar Atendido
                        </button>
                    ` : ''}
                    <button onclick="borrarMensajeCliente('${m.id}')" class="text-red-600 hover:underline px-1.5 py-1">
                        Eliminar
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function renderizarCargaVehiculoRuta(citasHoy) {
    const bloque = document.getElementById('bloque-carga-vehiculo');
    const pendientesHoy = citasHoy.filter(c => c.estado !== 'Completado');

    if (!pendientesHoy.length) {
        bloque.classList.add('hidden');
        return;
    }

    let totalM3Pendientes = 0;
    let totalTabletasSugeridas = 0;
    let cloroGranuladoBaseGr = 0;

    pendientesHoy.forEach(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId);
        const vol = cli && cli.piscina ? Number(cli.piscina.volumenM3) : 0;
        totalM3Pendientes += vol;
        totalTabletasSugeridas += Math.max(1, Math.round((vol / 22) * 2) / 2);
        cloroGranuladoBaseGr += Math.round(vol * 3);
    });

    const qTabletas = db.quimicos.find(q =>
        (q.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes('tableta')
    );
    const alertaStockTabletas = qTabletas && Number(qTabletas.stockActual) < totalTabletasSugeridas;

    bloque.classList.remove('hidden');
    bloque.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-bold text-xs uppercase tracking-wide text-sky-900">
                Carga Sugerida del Vehículo (${pendientesHoy.length} paradas pendientes • ${totalM3Pendientes} m³ totales)
            </h3>
            ${alertaStockTabletas ? `
                <span class="text-[11px] font-bold bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full">
                    Stock bajo en bodega: quedan ${qTabletas.stockActual} tabletas
                </span>
            ` : ''}
        </div>
        <div class="flex flex-wrap gap-2 text-xs">
            <span class="bg-white border border-sky-200 text-slate-800 px-3 py-1 rounded-lg font-medium">
                Tabletas Triple Acción: <strong>${totalTabletasSugeridas} unid.</strong>
            </span>
            <span class="bg-white border border-sky-200 text-slate-800 px-3 py-1 rounded-lg font-medium">
                Cloro Granulado reserva: <strong>~${(cloroGranuladoBaseGr / 1000).toFixed(2)} kg</strong>
            </span>
            <span class="bg-white border border-sky-200 text-slate-800 px-3 py-1 rounded-lg font-medium">
                Kit Regulador pH + Alguicida + Fotómetro/Gotas
            </span>
        </div>
    `;
}

window.imprimirHojaRutaDiaria = () => {
    const citasHoy = obtenerCitasRutaHoy();
    if (!citasHoy.length) {
        alert('No hay paradas en la hoja de ruta de hoy para imprimir.');
        return;
    }

    const fechaLegible = new Date().toLocaleDateString('es-CL', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });

    const filasHTML = citasHoy.map((item, idx) => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: '-', direccion: '-', telefono: '-', piscina: { volumenM3: 0, filtro: '-' } };
        const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: 'Mantención' };
        const tec = db.perfiles.find(p => p.id === item.tecnicoId);
        return `
            <tr>
                <td style="text-align:center;font-weight:bold;">${idx + 1}</td>
                <td>${item.hora} hrs</td>
                <td><strong>${cli.nombre}</strong><br><small>${cli.telefono}</small></td>
                <td>${cli.direccion}</td>
                <td>${cli.piscina.volumenM3} m³ (${cli.piscina.filtro})</td>
                <td>${srv.nombre}${tec ? `<br><small>Téc: ${tec.nombre}</small>` : ''}</td>
                <td>${cli.quimicosIncluidos ? 'Incluidos' : 'Cobro aparte'}</td>
                <td>${item.estado}</td>
            </tr>
        `;
    }).join('');

    const ventana = window.open('', '_blank', 'width=1050,height=720');
    if (!ventana) {
        alert('Permite las ventanas emergentes para imprimir la hoja de ruta.');
        return;
    }

    ventana.document.write(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <title>Hoja de Ruta Diaria — AquaGestión</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 20px; color: #0f172a; }
                h1 { font-size: 18px; margin: 0 0 4px 0; }
                p { font-size: 12px; color: #475569; margin: 0 0 14px 0; }
                table { width: 100%; border-collapse: collapse; font-size: 12px; }
                th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; }
                th { background: #f1f5f9; text-transform: uppercase; font-size: 11px; }
            </style>
        </head>
        <body>
            <h1>AquaGestión — Hoja de Ruta Diaria</h1>
            <p>${fechaLegible.charAt(0).toUpperCase() + fechaLegible.slice(1)} • Total paradas: ${citasHoy.length}</p>
            <table>
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Hora</th>
                        <th>Cliente</th>
                        <th>Dirección / Comuna</th>
                        <th>Piscina</th>
                        <th>Servicio / Técnico</th>
                        <th>Químicos</th>
                        <th>Estado</th>
                    </tr>
                </thead>
                <tbody>${filasHTML}</tbody>
            </table>
        </body>
        </html>
    `);
    ventana.document.close();
    ventana.focus();
    setTimeout(() => { ventana.print(); ventana.close(); }, 200);
};

window.enviarHojaRutaWhatsApp = () => {
    const citasHoy = obtenerCitasRutaHoy();
    if (!citasHoy.length) {
        alert('No hay paradas en la hoja de ruta de hoy.');
        return;
    }

    const selectFiltro = document.getElementById('filtro-ruta-tecnico');
    const tecSeleccionadoId = esAdmin ? (selectFiltro ? selectFiltro.value : '') : usuarioActualId;
    const tecDestino = db.perfiles.find(p => p.id === tecSeleccionadoId);

    const lineas = citasHoy.map((item, idx) => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: '-', direccion: '-', piscina: { volumenM3: 0 } };
        const estadoMarca = item.estado === 'Completado' ? '✅' : '⏳';
        return `${idx + 1}. ${estadoMarca} *${item.hora} hrs* — *${cli.nombre}* (${cli.piscina.volumenM3} m³)\n   📍 ${cli.direccion}`;
    }).join('\n');

    const texto = `*Hoja de Ruta AquaGestión — ${formatearFechaComprobante(obtenerFechaHoyLocal())}*\n\n${lineas}`;
    const tel = tecDestino ? normalizarTelefonoChile(tecDestino.telefono) : '';
    if (tel.length >= 11) {
        window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, '_blank');
    } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
    }
};

function renderizarHome() {
    renderizarMensajesPortalEnHome();

    const selectFiltroTec = document.getElementById('filtro-ruta-tecnico');
    if (selectFiltroTec) {
        if (esAdmin && db.perfiles.length > 0) {
            const valorPrevio = selectFiltroTec.value;
            selectFiltroTec.classList.remove('hidden');
            selectFiltroTec.innerHTML = `<option value="">Todos los técnicos</option>` +
                db.perfiles.map(p => `<option value="${p.id}" ${p.id === valorPrevio ? 'selected' : ''}>Ruta: ${p.nombre}</option>`).join('');
        } else {
            selectFiltroTec.classList.add('hidden');
        }
    }

    const citasHoy = obtenerCitasRutaHoy();
    const pendientes = citasHoy.filter(c => c.estado !== 'Completado').length;
    const completadas = citasHoy.filter(c => c.estado === 'Completado').length;
    const total = citasHoy.length;
    const porcentaje = total > 0 ? Math.round((completadas / total) * 100) : 0;

    let volTotalDia = 0;
    citasHoy.forEach(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId);
        if (cli && cli.piscina) volTotalDia += Number(cli.piscina.volumenM3) || 0;
    });

    const fechaLegible = new Date().toLocaleDateString('es-CL', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
    document.getElementById('subtitulo-hoy').textContent = fechaLegible.charAt(0).toUpperCase() + fechaLegible.slice(1);
    document.getElementById('resumen-hoy').textContent = `${completadas} de ${total} paradas completadas (${pendientes} pendientes)`;
    document.getElementById('resumen-volumen-ruta').textContent = `Volumen total ruta: ${volTotalDia} m³`;
    document.getElementById('badge-progreso-ruta').textContent = `${porcentaje}%`;
    document.getElementById('barra-progreso-ruta').style.width = `${porcentaje}%`;

    renderizarCargaVehiculoRuta(citasHoy);

    const contenedor = document.getElementById('lista-citas-hoy');
    if (!citasHoy.length) {
        contenedor.innerHTML = `
            <div class="bg-white p-8 rounded-xl border border-slate-200 text-center space-y-2">
                <p class="font-medium text-slate-700">No hay paradas asignadas en la hoja de ruta de hoy.</p>
                <p class="text-xs text-slate-500">Puedes agendar una nueva visita o revisar las próximas fechas en Calendario.</p>
            </div>
        `;
        return;
    }

    contenedor.innerHTML = citasHoy.map((item, idx) =>
        crearTarjetaVisitaHTML(item, true, {
            numero: idx + 1,
            esPrimera: idx === 0,
            esUltima: idx === citasHoy.length - 1
        })
    ).join('');
}

function renderizarClientes() {
    document.getElementById('tabla-clientes').innerHTML = db.clientes.map(c => {
        const tieneValorPropio = Number(c.valorMantencionNeto) > 0;
        const tribCliente = tieneValorPropio ? calcularTributario(c.valorMantencionNeto, false) : null;
        return `
            <tr class="border-b hover:bg-slate-50">
                <td class="p-3 font-medium text-slate-800">
                    <button type="button" onclick="abrirPerfilCliente('${c.id}')" class="text-left font-bold text-slate-900 hover:text-sky-600 hover:underline">
                        ${c.nombre}
                    </button>
                    <br><span class="text-xs text-slate-500">${c.rut} • ${c.tipoDocumento}</span>
                </td>
                <td class="p-3 text-sm text-slate-600">${c.direccion}<br><span class="text-xs text-sky-600">${c.telefono}</span></td>
                <td class="p-3 text-sm text-slate-600">${c.piscina.volumenM3} m³ • ${c.piscina.revestimiento} (${c.piscina.filtro})</td>
                <td class="p-3 text-xs">
                    <div class="flex flex-wrap gap-1 mb-1">
                        ${c.diaMantencion
                            ? `<span class="inline-block bg-sky-100 text-sky-800 font-semibold px-2 py-0.5 rounded-full">${c.diaMantencion}</span>`
                            : `<span class="inline-block bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">Sin día fijo</span>`
                        }
                        ${c.quimicosIncluidos
                            ? `<span class="inline-block bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full">Químicos inc.</span>`
                            : `<span class="inline-block bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full">Químicos aparte</span>`
                        }
                    </div>
                    <div class="text-slate-700 font-medium">
                        ${tieneValorPropio
                            ? `${formatearCLP(tribCliente.neto)} líq. <span class="text-slate-400">(${formatearCLP(tribCliente.total)} bruto)</span>`
                            : '<span class="text-slate-400">Tarifa catálogo</span>'
                        }
                    </div>
                </td>
                <td class="p-3 text-right space-x-2">
                    <button onclick="abrirPerfilCliente('${c.id}')" class="bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs px-2.5 py-1 rounded font-semibold">Ver Perfil</button>
                    <button onclick="editarCliente('${c.id}')" class="text-xs text-slate-600 hover:underline font-medium">Editar</button>
                    <button onclick="eliminarCliente('${c.id}')" class="text-xs text-red-600 hover:underline font-medium">Eliminar</button>
                </td>
            </tr>
        `;
    }).join('');

    document.getElementById('ag-cliente').innerHTML = db.clientes.map(c => {
        const extraDia = c.diaMantencion ? ` — ${c.diaMantencion}` : '';
        return `<option value="${c.id}">${c.nombre}${extraDia} (${c.tipoDocumento})</option>`;
    }).join('');

    const selectAgTec = document.getElementById('ag-tecnico');
    if (selectAgTec) {
        selectAgTec.innerHTML = `<option value="">Técnico: Sin asignar</option>` +
            db.perfiles.map(p => `<option value="${p.id}">${p.nombre} (${p.rol === 'admin' ? 'Admin' : 'Técnico'})</option>`).join('');
    }

    alCambiarClienteAgenda();
}

function sincronizarFormularioPerfilCliente(c) {
    document.getElementById('pcli-nombre').value = c.nombre;
    document.getElementById('pcli-rut').value = c.rut;
    document.getElementById('pcli-doc').value = c.tipoDocumento;
    document.getElementById('pcli-tel').value = c.telefono;
    document.getElementById('pcli-dir').value = c.direccion;
    document.getElementById('pcli-m3').value = c.piscina.volumenM3;
    document.getElementById('pcli-rev').value = c.piscina.revestimiento;
    document.getElementById('pcli-filtro').value = c.piscina.filtro;
    document.getElementById('pcli-dia').value = c.diaMantencion || '';
    document.getElementById('pcli-valor').value = Number(c.valorMantencionNeto) > 0 ? c.valorMantencionNeto : '';
    document.getElementById('pcli-valor-iva').checked = false;
    document.getElementById('pcli-quimicos-incluidos').checked = Boolean(c.quimicosIncluidos);
}

window.alternarEdicionPerfilCliente = (forzarEstado = null) => {
    editandoPerfilCliente = forzarEstado !== null ? forzarEstado : !editandoPerfilCliente;
    const c = db.clientes.find(item => item.id === clientePerfilActivoId);
    if (editandoPerfilCliente && c) {
        sincronizarFormularioPerfilCliente(c);
    }

    const panel = document.getElementById('panel-editar-perfil-cliente');
    const btn = document.getElementById('btn-toggle-editar-perfil');
    panel.classList.toggle('hidden', !editandoPerfilCliente);
    btn.textContent = editandoPerfilCliente ? 'Cerrar Edición' : 'Editar Perfil';
    btn.classList.toggle('bg-amber-50', editandoPerfilCliente);
    btn.classList.toggle('border-amber-300', editandoPerfilCliente);
    btn.classList.toggle('text-amber-800', editandoPerfilCliente);
};

window.abrirPerfilCliente = (id) => {
    clientePerfilActivoId = id;
    editandoPerfilCliente = false;
    const c = db.clientes.find(item => item.id === id);
    if (!c) return;

    const mesInput = document.getElementById('perfil-mes-cierre');
    if (!mesInput.value) mesInput.value = obtenerMesActualLocal();

    sincronizarFormularioPerfilCliente(c);
    document.getElementById('panel-editar-perfil-cliente').classList.add('hidden');
    const btnEdit = document.getElementById('btn-toggle-editar-perfil');
    btnEdit.textContent = 'Editar Perfil';
    btnEdit.classList.remove('bg-amber-50', 'border-amber-300', 'text-amber-800');

    secciones.forEach(s => {
        const secEl = document.getElementById(`vista-${s}`);
        if (secEl) secEl.classList.toggle('hidden', s !== 'perfil-cliente');
        const btn = document.getElementById(`nav-${s}`);
        if (btn) {
            btn.classList.toggle('bg-sky-600', s === 'clientes');
            btn.classList.toggle('text-white', s === 'clientes');
            btn.classList.toggle('text-slate-600', s !== 'clientes');
        }
    });

    renderizarPerfilCliente();
};

window.cerrarPerfilCliente = () => {
    clientePerfilActivoId = null;
    editandoPerfilCliente = false;
    cambiarVista('clientes');
};

window.agendarParaClienteDesdePerfil = () => {
    const id = clientePerfilActivoId;
    cambiarVista('agenda');
    if (id) {
        document.getElementById('ag-cliente').value = id;
        alCambiarClienteAgenda();
    }
};

function calcularDatosCierreMensualCliente(clienteId, mesYYYYMM) {
    const visitasCliente = db.agenda
        .filter(a => a.clienteId === clienteId)
        .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.hora || '').localeCompare(a.hora || ''));

    const completadasMes = visitasCliente.filter(
        a => a.estado === 'Completado' && (a.fecha || '').startsWith(mesYYYYMM)
    );

    let sumaServicios = 0;
    let sumaInsumos = 0;
    let sumaLiquido = 0;
    let sumaRetencion = 0;
    let sumaBruto = 0;
    let sumaPagado = 0;
    let sumaPendiente = 0;

    completadasMes.forEach(v => {
        const c = calcularTotalVisita(v);
        sumaServicios += c.netoServicio;
        sumaInsumos += c.netoInsumos;
        sumaLiquido += c.neto;
        sumaRetencion += c.iva;
        sumaBruto += c.total;
        if (v.estadoPago === 'Pagado') sumaPagado += c.total;
        else sumaPendiente += c.total;
    });

    return {
        visitasCliente,
        completadasMes,
        sumaServicios,
        sumaInsumos,
        sumaLiquido,
        sumaRetencion,
        sumaBruto,
        sumaPagado,
        sumaPendiente
    };
}

window.renderizarPerfilCliente = () => {
    if (!clientePerfilActivoId) return;
    const c = db.clientes.find(item => item.id === clientePerfilActivoId);
    if (!c) return;

    const mesSeleccionado = document.getElementById('perfil-mes-cierre').value || obtenerMesActualLocal();
    const datos = calcularDatosCierreMensualCliente(c.id, mesSeleccionado);
    const tieneValorPropio = Number(c.valorMantencionNeto) > 0;
    const tribCliente = tieneValorPropio ? calcularTributario(c.valorMantencionNeto, false) : null;

    document.getElementById('perfil-cli-titulo').textContent = c.nombre;
    document.getElementById('perfil-cli-subtitulo').textContent = `RUT: ${c.rut} • ${c.tipoDocumento}`;

    document.getElementById('perfil-ficha-resumen').innerHTML = `
        <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-1">
            <div class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Contacto y Ubicación</div>
            <div class="text-sm font-medium text-slate-800">${c.direccion}</div>
            <div class="text-xs text-sky-600 font-medium">${c.telefono}</div>
        </div>
        <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-1">
            <div class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ficha Técnica Piscina</div>
            <div class="text-sm font-medium text-slate-800">${c.piscina.volumenM3} m³ • ${c.piscina.revestimiento}</div>
            <div class="text-xs text-slate-500">Filtro de ${c.piscina.filtro}</div>
        </div>
        <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-1">
            <div class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Plan y Tarifa</div>
            <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${c.diaMantencion ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-600'}">
                    ${c.diaMantencion || 'Sin día fijo'}
                </span>
                <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${c.quimicosIncluidos ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                    ${c.quimicosIncluidos ? 'Químicos incluidos' : 'Químicos aparte'}
                </span>
            </div>
            <div class="text-xs font-semibold text-slate-800 pt-0.5">
                ${tieneValorPropio
                    ? `${formatearCLP(tribCliente.neto)} líq. (${formatearCLP(tribCliente.total)} bruto)`
                    : 'Tarifa estándar del catálogo'}
            </div>
        </div>
    `;

    document.getElementById('perfil-resumen-mensual').innerHTML = `
        <div class="bg-slate-50 p-3 rounded-xl border">
            <div class="text-[11px] text-slate-500">Visitas Mes</div>
            <div class="font-bold text-base text-slate-900 mt-0.5">${datos.completadasMes.length}</div>
        </div>
        <div class="bg-slate-50 p-3 rounded-xl border">
            <div class="text-[11px] text-slate-500">Servicios + Insumos</div>
            <div class="font-bold text-sm text-slate-800 mt-0.5">${formatearCLP(datos.sumaServicios)} + ${formatearCLP(datos.sumaInsumos)}</div>
        </div>
        <div class="bg-slate-50 p-3 rounded-xl border">
            <div class="text-[11px] text-slate-500">Total Líquido</div>
            <div class="font-bold text-base text-slate-900 mt-0.5">${formatearCLP(datos.sumaLiquido)}</div>
        </div>
        <div class="bg-amber-50 p-3 rounded-xl border border-amber-200">
            <div class="text-[11px] text-amber-800">Ret. 2ª Cat. (15,4%)</div>
            <div class="font-bold text-base text-amber-700 mt-0.5">${formatearCLP(datos.sumaRetencion)}</div>
        </div>
        <div class="bg-sky-50 p-3 rounded-xl border border-sky-200">
            <div class="text-[11px] text-sky-800">Total Bruto Mes</div>
            <div class="font-bold text-base text-sky-900 mt-0.5">${formatearCLP(datos.sumaBruto)}</div>
        </div>
        <div class="bg-rose-50 p-3 rounded-xl border border-rose-200">
            <div class="text-[11px] text-rose-800">Saldo Por Cobrar</div>
            <div class="font-bold text-base text-rose-700 mt-0.5">${formatearCLP(datos.sumaPendiente)}</div>
        </div>
    `;

    document.getElementById('perfil-total-visitas-badge').textContent = `${datos.visitasCliente.length} registros`;

    const contHist = document.getElementById('perfil-historial-cliente');
    if (!datos.visitasCliente.length) {
        contHist.innerHTML = `<div class="bg-white p-6 rounded-xl border text-center text-xs text-slate-500">Este cliente aún no tiene visitas en su historial.</div>`;
        return;
    }

    contHist.innerHTML = datos.visitasCliente.map(item => crearTarjetaVisitaHTML(item, false)).join('');
};

document.getElementById('form-perfil-cliente-detalle').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!clientePerfilActivoId) return;

    const valorBrutoONeto = Number(document.getElementById('pcli-valor').value) || 0;
    const incluyeIva = document.getElementById('pcli-valor-iva').checked;
    const valorMantencionNeto = valorBrutoONeto > 0
        ? calcularTributario(valorBrutoONeto, incluyeIva).neto
        : 0;

    await actualizarClienteDB(clientePerfilActivoId, {
        nombre: document.getElementById('pcli-nombre').value,
        rut: document.getElementById('pcli-rut').value,
        tipoDocumento: document.getElementById('pcli-doc').value,
        telefono: document.getElementById('pcli-tel').value,
        direccion: document.getElementById('pcli-dir').value,
        diaMantencion: document.getElementById('pcli-dia').value,
        valorMantencionNeto,
        quimicosIncluidos: document.getElementById('pcli-quimicos-incluidos').checked,
        piscina: {
            volumenM3: Number(document.getElementById('pcli-m3').value),
            revestimiento: document.getElementById('pcli-rev').value,
            filtro: document.getElementById('pcli-filtro').value
        }
    });

    await recargarDatos();
    alternarEdicionPerfilCliente(false);
});

window.enviarCierreMensualWA = () => {
    if (!clientePerfilActivoId) return;
    const c = db.clientes.find(item => item.id === clientePerfilActivoId);
    if (!c) return;

    const telefono = normalizarTelefonoChile(c.telefono);
    if (telefono.length < 11) {
        alert('El cliente no tiene un teléfono válido.');
        return;
    }

    const mesSeleccionado = document.getElementById('perfil-mes-cierre').value || obtenerMesActualLocal();
    const datos = calcularDatosCierreMensualCliente(c.id, mesSeleccionado);
    const detalleFechas = datos.completadasMes
        .slice()
        .reverse()
        .map(v => {
            const cost = calcularTotalVisita(v);
            return `• ${v.fecha}: ${formatearCLP(cost.total)} (${v.estadoPago})`;
        })
        .join('\n') || '• Sin visitas completadas en este período';

    const firmaContacto = perfilActivo
        ? `${perfilActivo.nombre}${perfilActivo.telefono ? ` (${perfilActivo.telefono})` : ''}`
        : 'AquaGestión';

    const mensaje = `Hola *${c.nombre}*, te enviamos el resumen de cierre mensual (*${mesSeleccionado}*) de mantención de piscina:\n\n` +
        `${detalleFechas}\n\n` +
        `*Resumen (${c.tipoDocumento}):*\n` +
        `• Líquido: ${formatearCLP(datos.sumaLiquido)}\n` +
        `• Retención 2ª Cat. (15,4%): ${formatearCLP(datos.sumaRetencion)}\n` +
        `• *Total Bruto Mes: ${formatearCLP(datos.sumaBruto)}*\n` +
        `• Pagado: ${formatearCLP(datos.sumaPagado)} | *Saldo Pendiente: ${formatearCLP(datos.sumaPendiente)}*\n\n` +
        `Saludos, *${firmaContacto}* — *AquaGestión*.`;

    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`, '_blank');
};

window.exportarCierreMensualClienteExcel = () => {
    if (typeof XLSX === 'undefined' || !clientePerfilActivoId) return;
    const c = db.clientes.find(item => item.id === clientePerfilActivoId);
    if (!c) return;

    const mesSeleccionado = document.getElementById('perfil-mes-cierre').value || obtenerMesActualLocal();
    const datos = calcularDatosCierreMensualCliente(c.id, mesSeleccionado);

    const filas = datos.completadasMes.map(v => {
        const srv = db.servicios.find(s => s.id === v.servicioId) || { nombre: 'Mantención' };
        const cost = calcularTotalVisita(v);
        return {
            Fecha: v.fecha,
            Hora: v.hora,
            Servicio: srv.nombre,
            Insumos_Aplicados: formatearInsumosTexto(v.insumosUsados),
            Quimicos_Incluidos: cost.insumosIncluidos ? 'Sí' : 'No',
            Cloro_Libre: v.cloro,
            Cloro_Total: v.cloroTotal,
            pH: v.ph,
            Alcalinidad: v.alcalinidad,
            Carbonatos: v.carbonatos,
            Servicio_Liquido_CLP: cost.netoServicio,
            Insumos_Liquido_CLP: cost.netoInsumos,
            Total_Liquido_CLP: cost.neto,
            Retencion_15_4_CLP: cost.iva,
            Total_Bruto_CLP: cost.total,
            Estado_Pago: v.estadoPago,
            Medio_Pago: v.metodoPago || '',
            Observaciones: v.notas
        };
    });

    filas.push({
        Fecha: 'TOTAL CIERRE ' + mesSeleccionado,
        Hora: '',
        Servicio: `${datos.completadasMes.length} visitas`,
        Insumos_Aplicados: '',
        Quimicos_Incluidos: '',
        Cloro_Libre: '',
        Cloro_Total: '',
        pH: '',
        Alcalinidad: '',
        Carbonatos: '',
        Servicio_Liquido_CLP: datos.sumaServicios,
        Insumos_Liquido_CLP: datos.sumaInsumos,
        Total_Liquido_CLP: datos.sumaLiquido,
        Retencion_15_4_CLP: datos.sumaRetencion,
        Total_Bruto_CLP: datos.sumaBruto,
        Estado_Pago: `Pagado: ${formatearCLP(datos.sumaPagado)}`,
        Medio_Pago: `Pendiente: ${formatearCLP(datos.sumaPendiente)}`,
        Observaciones: ''
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Cierre_Mensual');
    const nombreLimpio = c.nombre.replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `Cierre_${nombreLimpio}_${mesSeleccionado}.xlsx`);
};

window.editarCliente = (id) => {
    const c = db.clientes.find(item => item.id === id);
    if (!c) return;
    document.getElementById('cli-id').value = c.id;
    document.getElementById('cli-nombre').value = c.nombre;
    document.getElementById('cli-rut').value = c.rut;
    document.getElementById('cli-doc').value = c.tipoDocumento;
    document.getElementById('cli-tel').value = c.telefono;
    document.getElementById('cli-dir').value = c.direccion;
    document.getElementById('cli-m3').value = c.piscina.volumenM3;
    document.getElementById('cli-rev').value = c.piscina.revestimiento;
    document.getElementById('cli-filtro').value = c.piscina.filtro;
    document.getElementById('cli-dia').value = c.diaMantencion || '';
    document.getElementById('cli-valor').value = Number(c.valorMantencionNeto) > 0 ? c.valorMantencionNeto : '';
    document.getElementById('cli-valor-iva').checked = false;
    document.getElementById('cli-quimicos-incluidos').checked = Boolean(c.quimicosIncluidos);

    document.getElementById('titulo-form-cliente').textContent = 'Editando Cliente';
    document.getElementById('btn-submit-cli').textContent = 'Actualizar Cliente';
    document.getElementById('btn-cancelar-cli').classList.remove('hidden');
};

window.cancelarEdicionCliente = () => {
    document.getElementById('form-cliente').reset();
    document.getElementById('cli-id').value = '';
    document.getElementById('titulo-form-cliente').textContent = 'Nuevo Cliente y Ficha de Piscina';
    document.getElementById('btn-submit-cli').textContent = 'Guardar Cliente';
    document.getElementById('btn-cancelar-cli').classList.add('hidden');
};

window.eliminarCliente = async (id) => {
    if (!confirm('¿Eliminar este cliente y sus visitas asociadas?')) return;
    await eliminarClienteDB(id);
    await recargarDatos();
};

function renderizarServicios() {
    document.getElementById('tabla-servicios').innerHTML = db.servicios.map(s => {
        const trib = calcularTributario(s.valorNeto, false);
        return `
            <tr class="border-b hover:bg-slate-50">
                <td class="p-3 font-medium text-slate-800">${s.nombre}</td>
                <td class="p-3 text-right text-slate-600">${formatearCLP(trib.neto)}</td>
                <td class="p-3 text-right text-amber-600">${formatearCLP(trib.iva)}</td>
                <td class="p-3 text-right font-bold text-slate-900">${formatearCLP(trib.total)}</td>
                <td class="p-3 text-right space-x-2">
                    <button onclick="editarServicio('${s.id}')" class="text-xs text-sky-600 hover:underline font-medium">Editar</button>
                    <button onclick="eliminarServicio('${s.id}')" class="text-xs text-red-600 hover:underline font-medium">Eliminar</button>
                </td>
            </tr>
        `;
    }).join('');

    document.getElementById('ag-servicio').innerHTML = db.servicios.map(s => {
        const trib = calcularTributario(s.valorNeto, false);
        return `<option value="${s.id}">${s.nombre} — ${formatearCLP(trib.neto)} líq. (${formatearCLP(trib.total)} bruto)</option>`;
    }).join('');
}

window.editarServicio = (id) => {
    const s = db.servicios.find(item => item.id === id);
    if (!s) return;
    document.getElementById('srv-id').value = s.id;
    document.getElementById('srv-nombre').value = s.nombre;
    document.getElementById('srv-valor').value = s.valorNeto;
    document.getElementById('srv-incluye-iva').checked = false;

    document.getElementById('titulo-form-servicio').textContent = 'Editando Servicio';
    document.getElementById('btn-submit-srv').textContent = 'Actualizar Servicio';
    document.getElementById('btn-cancelar-srv').classList.remove('hidden');
};

window.cancelarEdicionServicio = () => {
    document.getElementById('form-servicio').reset();
    document.getElementById('srv-id').value = '';
    document.getElementById('titulo-form-servicio').textContent = 'Catálogo de Servicios y Retención 2ª Categoría (15,4%)';
    document.getElementById('btn-submit-srv').textContent = 'Agregar Servicio';
    document.getElementById('btn-cancelar-srv').classList.add('hidden');
};

window.eliminarServicio = async (id) => {
    if (!confirm('¿Eliminar este servicio del catálogo?')) return;
    await eliminarServicioDB(id);
    await recargarDatos();
};

window.actualizarPreviewMargenQuimico = () => {
    const costo = Number(document.getElementById('quim-costo').value) || 0;
    const valorInput = Number(document.getElementById('quim-valor').value) || 0;
    const incluyeIva = document.getElementById('quim-incluye-iva').checked;
    const { neto } = calcularTributario(valorInput, incluyeIva);
    const margen = calcularMargenProducto(costo, neto);
    const el = document.getElementById('preview-margen-quimico');
    const colorClase = margen.ganancia < 0 ? 'text-rose-600' : 'text-emerald-700';
    el.innerHTML = `Margen unitario: <strong class="${colorClase}">${formatearCLP(margen.ganancia)} (${margen.porcentaje}%)</strong>`;
};

window.ajustarStockRapidoQuimico = async (id, delta) => {
    const q = db.quimicos.find(item => item.id === id);
    if (!q) return;
    if (delta === null) {
        const entrada = prompt(`Stock actual de ${q.nombre} (${q.unidad}): ${q.stockActual}\nIngresa el nuevo stock total:`, q.stockActual);
        if (entrada === null) return;
        const nuevo = Number(entrada);
        if (isNaN(nuevo) || nuevo < 0) return;
        await actualizarStockQuimicoDB(id, nuevo);
    } else {
        await actualizarStockQuimicoDB(id, Number(q.stockActual) + delta);
    }
    await recargarDatos();
};

function renderizarQuimicos() {
    let valorCostoInventario = 0;
    let valorVentaInventario = 0;
    let productosStockBajo = 0;

    db.quimicos.forEach(q => {
        const stock = Number(q.stockActual) || 0;
        valorCostoInventario += stock * (Number(q.costoNeto) || 0);
        valorVentaInventario += stock * (Number(q.valorNeto) || 0);
        if (stock <= (Number(q.stockMinimo) || 0)) productosStockBajo++;
    });

    const badgeStock = document.getElementById('badge-stock-bajo');
    if (productosStockBajo > 0) {
        badgeStock.textContent = productosStockBajo;
        badgeStock.classList.remove('hidden');
    } else {
        badgeStock.classList.add('hidden');
    }

    const utilidadPotencial = valorVentaInventario - valorCostoInventario;
    document.getElementById('resumen-inventario-quimicos').innerHTML = `
        <div class="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
            <div class="text-xs text-slate-500">Productos en Catálogo</div>
            <div class="font-bold text-lg text-slate-900 mt-0.5">${db.quimicos.length}</div>
        </div>
        <div class="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
            <div class="text-xs text-slate-500">Costo Inventario Actual</div>
            <div class="font-bold text-lg text-slate-800 mt-0.5">${formatearCLP(valorCostoInventario)}</div>
        </div>
        <div class="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
            <div class="text-xs text-slate-500">Margen Potencial Stock</div>
            <div class="font-bold text-lg text-emerald-700 mt-0.5">${formatearCLP(utilidadPotencial)}</div>
        </div>
        <div class="p-3.5 rounded-xl border shadow-sm ${productosStockBajo > 0 ? 'bg-rose-50 border-rose-200' : 'bg-white border-slate-200'}">
            <div class="text-xs ${productosStockBajo > 0 ? 'text-rose-800 font-semibold' : 'text-slate-500'}">Alertas Stock Bajo</div>
            <div class="font-bold text-lg ${productosStockBajo > 0 ? 'text-rose-700' : 'text-slate-900'} mt-0.5">${productosStockBajo}</div>
        </div>
    `;

    document.getElementById('tabla-quimicos').innerHTML = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        const margen = calcularMargenProducto(q.costoNeto, trib.neto);
        const esBajo = Number(q.stockActual) <= Number(q.stockMinimo);

        return `
            <tr class="border-b hover:bg-slate-50 ${esBajo ? 'bg-rose-50/40' : ''}">
                <td class="p-3">
                    <div class="font-medium text-slate-800">${q.nombre}</div>
                    <div class="text-xs text-slate-400">Unidad: ${q.unidad} • Mínimo: ${q.stockMinimo}</div>
                </td>
                <td class="p-3 text-center">
                    <div class="inline-flex items-center gap-1.5">
                        <button type="button" onclick="ajustarStockRapidoQuimico('${q.id}', -1)" class="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs">-</button>
                        <button type="button" onclick="ajustarStockRapidoQuimico('${q.id}', null)" title="Clic para editar stock"
                            class="px-2.5 py-0.5 rounded-full text-xs font-bold cursor-pointer ${esBajo ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-800'}">
                            ${q.stockActual} ${q.unidad}${Number(q.stockActual) === 1 ? '' : 's'}
                        </button>
                        <button type="button" onclick="ajustarStockRapidoQuimico('${q.id}', 1)" class="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs">+</button>
                    </div>
                    ${esBajo ? '<div class="text-[10px] font-bold text-rose-600 mt-0.5">Reponer stock</div>' : ''}
                </td>
                <td class="p-3 text-right text-sm text-slate-600">${formatearCLP(q.costoNeto)}</td>
                <td class="p-3 text-right text-sm text-slate-700">${formatearCLP(trib.neto)}</td>
                <td class="p-3 text-right text-xs">
                    <span class="font-bold ${margen.ganancia < 0 ? 'text-rose-600' : 'text-emerald-700'}">
                        ${formatearCLP(margen.ganancia)} (${margen.porcentaje}%)
                    </span>
                </td>
                <td class="p-3 text-right font-bold text-slate-900">${formatearCLP(trib.total)}</td>
                <td class="p-3 text-right space-x-2">
                    <button onclick="editarQuimico('${q.id}')" class="text-xs text-sky-600 hover:underline font-medium">Editar</button>
                    <button onclick="eliminarQuimico('${q.id}')" class="text-xs text-red-600 hover:underline font-medium">Eliminar</button>
                </td>
            </tr>
        `;
    }).join('');
}

window.editarQuimico = (id) => {
    const q = db.quimicos.find(item => item.id === id);
    if (!q) return;
    document.getElementById('quim-id').value = q.id;
    document.getElementById('quim-nombre').value = q.nombre;
    document.getElementById('quim-unidad').value = q.unidad;
    document.getElementById('quim-costo').value = q.costoNeto || 0;
    document.getElementById('quim-valor').value = q.valorNeto;
    document.getElementById('quim-stock').value = q.stockActual || 0;
    document.getElementById('quim-stock-min').value = q.stockMinimo || 0;
    document.getElementById('quim-incluye-iva').checked = false;
    actualizarPreviewMargenQuimico();

    document.getElementById('titulo-form-quimico').textContent = 'Editando Químico / Insumo';
    document.getElementById('btn-submit-quim').textContent = 'Actualizar Insumo';
    document.getElementById('btn-cancelar-quim').classList.remove('hidden');
};

window.cancelarEdicionQuimico = () => {
    document.getElementById('form-quimico').reset();
    document.getElementById('quim-id').value = '';
    document.getElementById('quim-costo').value = 0;
    document.getElementById('quim-stock').value = 0;
    document.getElementById('quim-stock-min').value = 2;
    actualizarPreviewMargenQuimico();
    document.getElementById('titulo-form-quimico').textContent = 'Agregar Químico o Insumo (Inventario y Margen)';
    document.getElementById('btn-submit-quim').textContent = 'Guardar Insumo';
    document.getElementById('btn-cancelar-quim').classList.add('hidden');
};

window.eliminarQuimico = async (id) => {
    if (!confirm('¿Eliminar este químico/insumo?')) return;
    await eliminarQuimicoDB(id);
    await recargarDatos();
};

function renderizarUsuarios() {
    if (!esAdmin) return;
    document.getElementById('tabla-usuarios').innerHTML = db.perfiles.map(u => `
        <tr class="border-b hover:bg-slate-50 text-sm">
            <td class="p-3 font-medium text-slate-800">${u.nombre}</td>
            <td class="p-3 text-slate-600">${u.email}</td>
            <td class="p-3 text-sky-600">${u.telefono || '-'}</td>
            <td class="p-3">
                <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${u.rol === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-sky-100 text-sky-700'}">
                    ${u.rol === 'admin' ? 'Administrador' : 'Técnico'}
                </span>
            </td>
            <td class="p-3 text-right space-x-2">
                <button onclick="editarUsuario('${u.id}')" class="text-xs text-sky-600 hover:underline font-medium">Editar</button>
                ${u.id !== usuarioActualId ? `<button onclick="eliminarUsuario('${u.id}')" class="text-xs text-red-600 hover:underline font-medium">Eliminar</button>` : ''}
            </td>
        </tr>
    `).join('');
}

window.editarUsuario = (id) => {
    const u = db.perfiles.find(item => item.id === id);
    if (!u) return;
    document.getElementById('usr-id').value = u.id;
    document.getElementById('usr-nombre').value = u.nombre;
    document.getElementById('usr-email').value = u.email;
    document.getElementById('usr-tel').value = u.telefono || '';
    document.getElementById('usr-email').disabled = true;
    document.getElementById('usr-pass').required = false;
    document.getElementById('usr-pass').disabled = true;
    document.getElementById('usr-pass').placeholder = 'Contraseña sin cambios';
    document.getElementById('usr-rol').value = u.rol;

    document.getElementById('titulo-form-usuario').textContent = 'Editando Perfil de Usuario';
    document.getElementById('btn-submit-usr').textContent = 'Actualizar Usuario';
    document.getElementById('btn-cancelar-usr').classList.remove('hidden');
};

window.cancelarEdicionUsuario = () => {
    document.getElementById('form-usuario').reset();
    document.getElementById('usr-id').value = '';
    document.getElementById('usr-email').disabled = false;
    document.getElementById('usr-pass').required = true;
    document.getElementById('usr-pass').disabled = false;
    document.getElementById('usr-pass').placeholder = 'Contraseña (mín. 6 caracteres)';
    document.getElementById('titulo-form-usuario').textContent = 'Crear Cuenta de Usuario / Técnico';
    document.getElementById('btn-submit-usr').textContent = 'Crear Usuario';
    document.getElementById('btn-cancelar-usr').classList.add('hidden');
};

window.eliminarUsuario = async (id) => {
    if (!confirm('¿Eliminar permanentemente esta cuenta de usuario?')) return;
    await eliminarUsuarioDB(id);
    await recargarDatos();
};

function formatearInsumosTexto(insumosUsados = []) {
    if (!insumosUsados.length) return 'Sin insumos adicionales';
    return insumosUsados.map(u => {
        const q = db.quimicos.find(itemQ => itemQ.id === u.quimicoId);
        return q ? `${u.cantidad} x ${q.nombre}` : '';
    }).filter(Boolean).join(', ');
}

function renderizarAgendaYHistorial() {
    const listaAgenda = document.getElementById('lista-agenda');
    const tablaHistorial = document.getElementById('tabla-historial');

    if (!db.agenda.length) {
        listaAgenda.innerHTML = `
            <div class="bg-white p-8 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
                No hay visitas agendadas todavía.
            </div>
        `;
    } else {
        const gruposPorFecha = {};
        const ordenados = [...db.agenda].sort((a, b) => {
            const cmpFecha = (a.fecha || '').localeCompare(b.fecha || '');
            return cmpFecha !== 0 ? cmpFecha : (a.hora || '').localeCompare(b.hora || '');
        });

        ordenados.forEach(item => {
            const clave = item.fecha || 'Sin fecha';
            if (!gruposPorFecha[clave]) gruposPorFecha[clave] = [];
            gruposPorFecha[clave].push(item);
        });

        listaAgenda.innerHTML = Object.entries(gruposPorFecha).map(([fechaISO, itemsDia]) => {
            const tituloDia = formatearEncabezadoDiaAgenda(fechaISO);
            return `
                <div class="space-y-2.5">
                    <div class="flex items-center justify-between bg-slate-800 text-white px-4 py-2 rounded-xl shadow-sm">
                        <span class="font-bold text-sm tracking-wide">${tituloDia}</span>
                        <span class="text-xs bg-slate-700 text-slate-200 px-2.5 py-0.5 rounded-full">
                            ${itemsDia.length} ${itemsDia.length === 1 ? 'cliente' : 'clientes'}
                        </span>
                    </div>
                    <div class="space-y-2.5 pl-0 sm:pl-2">
                        ${itemsDia.map(item => crearTarjetaVisitaHTML(item, true)).join('')}
                    </div>
                </div>
            `;
        }).join('');
    }

    const completados = db.agenda.filter(i => i.estado === 'Completado');
    let sumaNeto = 0, sumaIva = 0, sumaTotal = 0, sumaPagado = 0, sumaPendiente = 0;

    tablaHistorial.innerHTML = completados.map(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: '-', tipoDocumento: '-' };
        const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: '-', valorNeto: 0 };
        const costos = calcularTotalVisita(item);
        const esPagado = item.estadoPago === 'Pagado';

        sumaNeto += costos.neto;
        sumaIva += costos.iva;
        sumaTotal += costos.total;
        if (esPagado) sumaPagado += costos.total;
        else sumaPendiente += costos.total;

        return `
            <tr class="border-b hover:bg-slate-50 text-sm">
                <td class="p-3">${item.fecha}</td>
                <td class="p-3 font-medium">${cli.nombre} <span class="text-xs text-slate-400">(${cli.tipoDocumento})</span></td>
                <td class="p-3">
                    <div>${srv.nombre}</div>
                    <div class="text-xs text-sky-700">${formatearInsumosTexto(item.insumosUsados)}${costos.insumosIncluidos ? ' (incluidos)' : ''}</div>
                    <div class="text-xs text-slate-500">
                        Cloro L/T: ${item.cloro || '-'} / ${item.cloroTotal || '-'} | pH: ${item.ph || '-'} | Alc.: ${item.alcalinidad || '-'} | Carb.: ${item.carbonatos || '-'} — ${item.notas}
                    </div>
                </td>
                <td class="p-3">
                    <button type="button" onclick="cambiarEstadoPagoRapido('${item.id}', '${item.estadoPago}')"
                        class="text-xs font-bold px-2.5 py-1 rounded-full cursor-pointer ${esPagado ? 'bg-sky-100 text-sky-700 hover:bg-sky-200' : 'bg-rose-100 text-rose-700 hover:bg-rose-200'}">
                        ${esPagado ? `Pagado${item.metodoPago ? ` (${item.metodoPago})` : ''}` : 'Pendiente'}
                    </button>
                </td>
                <td class="p-3 text-right">${formatearCLP(costos.neto)}</td>
                <td class="p-3 text-right text-amber-600">${formatearCLP(costos.iva)}</td>
                <td class="p-3 text-right font-bold">${formatearCLP(costos.total)}</td>
                <td class="p-3 text-right space-x-2">
                    <button type="button" onclick="generarComprobanteVisita('${item.id}')" class="text-xs text-sky-600 hover:underline font-medium">PNG</button>
                    <button type="button" onclick="imprimirComprobanteVisita('${item.id}')" class="text-xs text-slate-700 hover:underline font-medium">Imprimir</button>
                    <button type="button" onclick="enviarComprobanteWhatsAppAdmin('${item.id}')" class="text-xs text-emerald-700 hover:underline font-medium">WA</button>
                    <button type="button" onclick="abrirModalVisita('${item.id}')" class="text-xs text-amber-700 hover:underline font-medium">Editar</button>
                </td>
            </tr>
        `;
    }).join('');

    document.getElementById('resumen-tributario').innerHTML = `
        <div class="flex flex-wrap gap-5 items-center">
            <span>Líquido: <strong>${formatearCLP(sumaNeto)}</strong></span>
            <span>Ret. 15,4%: <strong class="text-amber-600">${formatearCLP(sumaIva)}</strong></span>
            <span>Bruto: <strong>${formatearCLP(sumaTotal)}</strong></span>
            <span>Pagado: <strong class="text-sky-700">${formatearCLP(sumaPagado)}</strong></span>
            <span>Por Cobrar: <strong class="text-rose-600">${formatearCLP(sumaPendiente)}</strong></span>
        </div>
        <button onclick="exportarExcel()" class="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-medium text-sm">
            Exportar a Excel (.xlsx)
        </button>
    `;
}

window.eliminarVisita = async (id) => {
    if (!confirm('¿Eliminar esta visita agendada?')) return;
    await eliminarAgendaDB(id);
    await recargarDatos();
};

window.actualizarCalculadoraDosis = () => {
    const vol = Number(volumenPiscinaActiva) || 0;
    const cloroLibre = parseFloat((document.getElementById('vis-cloro').value || '').replace(',', '.'));
    const cloroTotal = parseFloat((document.getElementById('vis-cloro-total').value || '').replace(',', '.'));
    const phActual = parseFloat((document.getElementById('vis-ph').value || '').replace(',', '.'));
    const alcalinidadActual = parseFloat((document.getElementById('vis-alcalinidad').value || '').replace(',', '.'));
    const carbonatosActual = parseFloat((document.getElementById('vis-carbonatos').value || '').replace(',', '.'));
    const contenedor = document.getElementById('resultado-calculadora-dosis');

    if (!vol) {
        contenedor.innerHTML = '<div>El cliente no tiene volumen (m³) registrado en su ficha.</div>';
        return;
    }

    const sugerencias = [];

    if (!isNaN(cloroLibre) && cloroLibre < 1.5) {
        const deficitCloro = Math.max(0, 1.8 - cloroLibre);
        const gramosCloro = Math.round(deficitCloro * 1.8 * vol);
        sugerencias.push(`• <strong>Cloro Granulado:</strong> Aplicar aprox. <strong>${gramosCloro} g</strong> para subir cloro libre a 1.8 ppm.`);
    } else if (!isNaN(cloroLibre) && cloroLibre > 3.0) {
        sugerencias.push(`• <strong>Cloro Libre Alto (${cloroLibre} ppm):</strong> No agregar cloro; esperar disipación.`);
    } else {
        sugerencias.push(`• <strong>Cloro Libre OK:</strong> Mantener dosificación semanal estándar.`);
    }

    if (!isNaN(cloroLibre) && !isNaN(cloroTotal)) {
        const cloraminas = Math.max(0, cloroTotal - cloroLibre);
        if (cloraminas > 0.3) {
            const gramosChoque = Math.round(cloraminas * 10 * 1.8 * vol);
            sugerencias.push(`• <strong class="text-amber-800">Cloro Combinado (${cloraminas.toFixed(1)} ppm):</strong> Se sugiere cloración de choque (~<strong>${gramosChoque} g</strong> cloro granulado).`);
        }
    }

    const tabletas = Math.max(1, Math.round((vol / 22) * 2) / 2);
    sugerencias.push(`• <strong>Tabletas Triple Acción (200g):</strong> <strong>${tabletas}</strong> tableta(s) en skimmer/boyas.`);

    if (!isNaN(phActual)) {
        if (phActual > 7.6) {
            const pasos = (phActual - 7.4) / 0.2;
            const gramosPhMenos = Math.round(pasos * 10 * vol);
            sugerencias.push(`• <strong>Reductor pH (pH-):</strong> Aplicar aprox. <strong>${gramosPhMenos} g</strong> para bajar pH a 7.4.`);
        } else if (phActual < 7.2) {
            const pasos = (7.4 - phActual) / 0.2;
            const gramosPhMas = Math.round(pasos * 10 * vol);
            sugerencias.push(`• <strong>Elevador pH (pH+):</strong> Aplicar aprox. <strong>${gramosPhMas} g</strong> para subir pH a 7.4.`);
        }
    }

    if (!isNaN(alcalinidadActual)) {
        if (alcalinidadActual < 80) {
            const deficitAlc = 100 - alcalinidadActual;
            const gramosBicarb = Math.round((deficitAlc / 10) * 17 * vol);
            sugerencias.push(`• <strong>Alcalinidad Baja (${alcalinidadActual} ppm):</strong> Aplicar aprox. <strong>${gramosBicarb} g</strong> de Bicarbonato de Sodio para llevar a 100 ppm.`);
        } else if (alcalinidadActual > 120) {
            sugerencias.push(`• <strong>Alcalinidad Alta (${alcalinidadActual} ppm):</strong> Ajustar gradualmente con reductor de pH/ácido.`);
        }
    }

    if (!isNaN(carbonatosActual)) {
        if (carbonatosActual < 200) {
            sugerencias.push(`• <strong>Carbonatos / Dureza Baja (${carbonatosActual} ppm):</strong> Evaluar incrementador de dureza cálcica (objetivo 200–400 ppm).`);
        } else if (carbonatosActual > 400) {
            sugerencias.push(`• <strong>Carbonatos / Dureza Alta (${carbonatosActual} ppm):</strong> Usar secuestrante de cal / anti-incrustante.`);
        }
    }

    contenedor.innerHTML = sugerencias.join('');
};

window.alternarMetodoPagoModal = () => {
    const estado = document.getElementById('vis-estado-pago').value;
    const selectMetodo = document.getElementById('vis-metodo-pago');
    const esPagado = estado === 'Pagado';
    selectMetodo.disabled = !esPagado;
    selectMetodo.classList.toggle('bg-slate-100', !esPagado);
};

window.validarStockInsumosModal = () => {
    let hayExceso = false;
    document.querySelectorAll('.input-insumo-cant').forEach(input => {
        const cant = Number(input.value) || 0;
        const maxDisponible = Number(input.dataset.maxStock) || 0;
        const alertaEl = input.closest('.fila-insumo-modal')?.querySelector('.alerta-exceso-stock');
        const excede = cant > maxDisponible;

        input.classList.toggle('border-rose-500', excede);
        input.classList.toggle('bg-rose-50', excede);
        input.classList.toggle('text-rose-700', excede);
        input.classList.toggle('font-bold', excede);

        if (alertaEl) {
            alertaEl.classList.toggle('hidden', !excede);
        }
        if (excede) hayExceso = true;
    });

    const btnGuardar = document.querySelector('#form-completar-visita button[type="submit"]');
    if (btnGuardar) {
        btnGuardar.disabled = hayExceso;
        btnGuardar.classList.toggle('opacity-50', hayExceso);
        btnGuardar.classList.toggle('cursor-not-allowed', hayExceso);
    }
    return !hayExceso;
};

window.abrirModalVisita = (id) => {
    visitaActivaId = id;
    const item = db.agenda.find(a => a.id === id);
    if (!item) return;

    const cli = db.clientes.find(c => c.id === item.clienteId);
    const costos = calcularTotalVisita(item);
    volumenPiscinaActiva = cli && cli.piscina ? Number(cli.piscina.volumenM3) : 0;

    document.getElementById('modal-visita-titulo').textContent =
        item.estado === 'Completado' ? 'Editar Cobro, Parámetros e Insumos' : 'Registrar Visita en Terreno';
    document.getElementById('modal-badge-volumen').textContent = `${volumenPiscinaActiva} m³`;
    document.getElementById('calc-vol-titulo').textContent = `${volumenPiscinaActiva} m³`;
    document.getElementById('vis-cloro').value = item.cloro || '1.5 ppm';
    document.getElementById('vis-cloro-total').value = item.cloroTotal || item.cloro || '1.5 ppm';
    document.getElementById('vis-ph').value = item.ph || '7.4';
    document.getElementById('vis-alcalinidad').value = item.alcalinidad || '100 ppm';
    document.getElementById('vis-carbonatos').value = item.carbonatos || '250 ppm';
    document.getElementById('vis-valor-servicio').value = costos.netoServicio;
    document.getElementById('vis-insumos-incluidos').checked = costos.insumosIncluidos;
    document.getElementById('vis-estado-pago').value = item.estadoPago || 'Pendiente';
    document.getElementById('vis-metodo-pago').value = item.metodoPago || 'Transferencia';
    document.getElementById('vis-notas').value = item.notas || 'Limpieza completa y niveles estables.';
    alternarMetodoPagoModal();
    actualizarCalculadoraDosis();

    const mapaCantidades = {};
    (item.insumosUsados || []).forEach(u => {
        mapaCantidades[u.quimicoId] = (mapaCantidades[u.quimicoId] || 0) + Number(u.cantidad);
    });

    document.getElementById('modal-lista-insumos').innerHTML = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        const cantActual = mapaCantidades[q.id] || 0;
        const yaDescontado = item.estado === 'Completado' ? cantActual : 0;
        const maxDisponible = Math.max(0, (Number(q.stockActual) || 0) + yaDescontado);
        const esBajo = Number(q.stockActual) <= Number(q.stockMinimo);
        const sinStock = maxDisponible <= 0;

        return `
            <div class="fila-insumo-modal border-b pb-2 space-y-1">
                <div class="flex items-center justify-between gap-2 text-sm">
                    <div>
                        <div class="font-medium text-slate-800">${q.nombre}</div>
                        <div class="text-xs text-slate-500">
                            ${formatearCLP(trib.neto)} líq. / ${q.unidad} •
                            <span class="${esBajo ? 'text-rose-600 font-semibold' : 'text-emerald-700'}">
                                Disponible: ${maxDisponible} ${q.unidad}${maxDisponible === 1 ? '' : 's'}
                            </span>
                        </div>
                    </div>
                    <input type="number" min="0" max="${maxDisponible}" step="0.5" value="${cantActual}"
                        ${sinStock ? 'disabled title="Sin stock disponible en inventario"' : ''}
                        oninput="validarStockInsumosModal()"
                        data-quimico-id="${q.id}"
                        data-quimico-nombre="${q.nombre}"
                        data-max-stock="${maxDisponible}"
                        class="input-insumo-cant border rounded-lg w-20 px-2 py-1 text-right ${sinStock ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : ''}">
                </div>
                <div class="alerta-exceso-stock hidden text-[11px] font-semibold text-rose-600">
                    Supera el stock disponible (máx. ${maxDisponible} ${q.unidad}${maxDisponible === 1 ? '' : 's'}).
                </div>
            </div>
        `;
    }).join('');
    validarStockInsumosModal();
    document.getElementById('modal-visita').classList.remove('hidden');
};

window.cerrarModalVisita = () => {
    visitaActivaId = null;
    volumenPiscinaActiva = 0;
    document.getElementById('modal-visita').classList.add('hidden');
};

document.getElementById('form-completar-visita').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!visitaActivaId) return;

    if (!validarStockInsumosModal()) {
        alert('No puedes descontar más unidades de las disponibles en inventario.');
        return;
    }

    const visitaAnterior = db.agenda.find(a => a.id === visitaActivaId);
    const prevMapa = {};
    if (visitaAnterior && visitaAnterior.estado === 'Completado') {
        (visitaAnterior.insumosUsados || []).forEach(u => {
            prevMapa[u.quimicoId] = (prevMapa[u.quimicoId] || 0) + Number(u.cantidad);
        });
    }

    const insumosUsados = [];
    const nuevoMapa = {};
    const erroresStock = [];

    document.querySelectorAll('.input-insumo-cant').forEach(input => {
        const cantidad = Number(input.value) || 0;
        const maxDisponible = Number(input.dataset.maxStock) || 0;
        if (cantidad > maxDisponible) {
            erroresStock.push(`• ${input.dataset.quimicoNombre}: ingresaste ${cantidad}, disponible ${maxDisponible}`);
        }
        if (cantidad > 0) {
            insumosUsados.push({ quimicoId: input.dataset.quimicoId, cantidad });
            nuevoMapa[input.dataset.quimicoId] = (nuevoMapa[input.dataset.quimicoId] || 0) + cantidad;
        }
    });

    if (erroresStock.length) {
        alert(`Stock insuficiente en inventario:\n\n${erroresStock.join('\n')}`);
        return;
    }

    const idsQuimicosAfectados = new Set([...Object.keys(prevMapa), ...Object.keys(nuevoMapa)]);
    for (const qId of idsQuimicosAfectados) {
        const q = db.quimicos.find(item => item.id === qId);
        if (!q) continue;
        const deltaConsumido = (nuevoMapa[qId] || 0) - (prevMapa[qId] || 0);
        if (deltaConsumido !== 0) {
            const nuevoStock = Math.max(0, Number(q.stockActual) - deltaConsumido);
            await actualizarStockQuimicoDB(qId, nuevoStock);
        }
    }

    const estadoPago = document.getElementById('vis-estado-pago').value;
    const metodoPago = estadoPago === 'Pagado' ? document.getElementById('vis-metodo-pago').value : '';
    const valorServicioNeto = Number(document.getElementById('vis-valor-servicio').value) || 0;
    const insumosIncluidos = document.getElementById('vis-insumos-incluidos').checked;

    await completarVisitaDB(visitaActivaId, {
        valorServicioNeto,
        cobrarInsumos: !insumosIncluidos,
        cloro: document.getElementById('vis-cloro').value,
        cloroTotal: document.getElementById('vis-cloro-total').value,
        ph: document.getElementById('vis-ph').value,
        alcalinidad: document.getElementById('vis-alcalinidad').value,
        carbonatos: document.getElementById('vis-carbonatos').value,
        notas: document.getElementById('vis-notas').value,
        insumosUsados,
        estadoPago,
        metodoPago
    });

    cerrarModalVisita();
    await recargarDatos();
});

document.getElementById('form-cliente').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cli-id').value;
    const valorBrutoONeto = Number(document.getElementById('cli-valor').value) || 0;
    const incluyeIva = document.getElementById('cli-valor-iva').checked;
    const valorMantencionNeto = valorBrutoONeto > 0
        ? calcularTributario(valorBrutoONeto, incluyeIva).neto
        : 0;

    const datos = {
        nombre: document.getElementById('cli-nombre').value,
        rut: document.getElementById('cli-rut').value,
        tipoDocumento: document.getElementById('cli-doc').value,
        telefono: document.getElementById('cli-tel').value,
        direccion: document.getElementById('cli-dir').value,
        diaMantencion: document.getElementById('cli-dia').value,
        valorMantencionNeto,
        quimicosIncluidos: document.getElementById('cli-quimicos-incluidos').checked,
        piscina: {
            volumenM3: Number(document.getElementById('cli-m3').value),
            revestimiento: document.getElementById('cli-rev').value,
            filtro: document.getElementById('cli-filtro').value
        }
    };
    if (id) await actualizarClienteDB(id, datos);
    else await crearClienteDB(datos);
    cancelarEdicionCliente();
    await recargarDatos();
});

document.getElementById('form-servicio').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('srv-id').value;
    const { neto } = calcularTributario(document.getElementById('srv-valor').value, document.getElementById('srv-incluye-iva').checked);
    const datos = { nombre: document.getElementById('srv-nombre').value, valorNeto: neto };
    if (id) await actualizarServicioDB(id, datos);
    else await crearServicioDB(datos);
    cancelarEdicionServicio();
    await recargarDatos();
});

document.getElementById('form-quimico').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('quim-id').value;
    const { neto } = calcularTributario(document.getElementById('quim-valor').value, document.getElementById('quim-incluye-iva').checked);
    const datos = {
        nombre: document.getElementById('quim-nombre').value,
        unidad: document.getElementById('quim-unidad').value,
        costoNeto: Number(document.getElementById('quim-costo').value) || 0,
        valorNeto: neto,
        stockActual: Number(document.getElementById('quim-stock').value) || 0,
        stockMinimo: Number(document.getElementById('quim-stock-min').value) || 0
    };
    if (id) await actualizarQuimicoDB(id, datos);
    else await crearQuimicoDB(datos);
    cancelarEdicionQuimico();
    await recargarDatos();
});

document.getElementById('form-usuario').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('usr-id').value;
    const nombre = document.getElementById('usr-nombre').value.trim();
    const telefono = document.getElementById('usr-tel').value.trim();
    const rol = document.getElementById('usr-rol').value;

    if (id) {
        await actualizarPerfilDB(id, { nombre, telefono, rol });
    } else {
        const email = document.getElementById('usr-email').value.trim();
        const password = document.getElementById('usr-pass').value;
        await crearUsuarioDB({ nombre, email, telefono, password, rol });
    }
    cancelarEdicionUsuario();
    await recargarDatos();
});

document.getElementById('form-agenda').addEventListener('submit', async (e) => {
    e.preventDefault();
    await crearAgendaDB({
        fecha: document.getElementById('ag-fecha').value,
        hora: document.getElementById('ag-hora').value,
        clienteId: document.getElementById('ag-cliente').value,
        servicioId: document.getElementById('ag-servicio').value,
        tecnicoId: document.getElementById('ag-tecnico').value || null
    });
    e.target.reset();
    document.getElementById('ag-fecha').value = obtenerFechaHoyLocal();
    await recargarDatos();
});

window.exportarExcel = () => {
    if (typeof XLSX === 'undefined') return;
    const wb = XLSX.utils.book_new();

    const datosHistorial = db.agenda.filter(a => a.estado === 'Completado').map(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || {};
        const srv = db.servicios.find(s => s.id === item.servicioId) || {};
        const costos = calcularTotalVisita(item);
        return {
            Fecha: item.fecha,
            Hora: item.hora,
            RUT: cli.rut || '',
            Cliente: cli.nombre || '',
            Documento: cli.tipoDocumento || '',
            Servicio: srv.nombre || '',
            Insumos_Aplicados: formatearInsumosTexto(item.insumosUsados),
            Quimicos_Incluidos: costos.insumosIncluidos ? 'Sí' : 'No',
            Cloro_Libre: item.cloro,
            Cloro_Total: item.cloroTotal,
            pH: item.ph,
            Alcalinidad: item.alcalinidad,
            Carbonatos: item.carbonatos,
            Estado_Pago: item.estadoPago || 'Pendiente',
            Medio_Pago: item.metodoPago || '',
            Liquido_CLP: costos.neto,
            Retencion_15_4_CLP: costos.iva,
            Total_Bruto_CLP: costos.total,
            Observaciones: item.notas
        };
    });

    const datosClientes = db.clientes.map(c => ({
        Nombre: c.nombre,
        RUT: c.rut,
        Documento: c.tipoDocumento,
        Telefono: c.telefono,
        Direccion: c.direccion,
        Dia_Mantencion: c.diaMantencion || 'Sin día fijo',
        Valor_Mantencion_Liquido_CLP: Number(c.valorMantencionNeto) || 0,
        Quimicos_Incluidos: c.quimicosIncluidos ? 'Sí' : 'No',
        Volumen_m3: c.piscina.volumenM3,
        Revestimiento: c.piscina.revestimiento,
        Filtro: c.piscina.filtro
    }));

    const datosQuimicos = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        const margen = calcularMargenProducto(q.costoNeto, trib.neto);
        return {
            Insumo: q.nombre,
            Unidad: q.unidad,
            Stock_Actual: q.stockActual,
            Stock_Minimo: q.stockMinimo,
            Costo_Neto_CLP: margen.costo,
            Venta_Liquido_CLP: trib.neto,
            Margen_Unitario_CLP: margen.ganancia,
            Margen_Porcentaje: `${margen.porcentaje}%`,
            Retencion_15_4_CLP: trib.iva,
            Venta_Bruto_CLP: trib.total
        };
    });

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosHistorial), 'Historial_y_Retencion');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosClientes), 'Clientes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosQuimicos), 'Quimicos_Insumos');

    XLSX.writeFile(wb, `AquaGestion_Reporte_${obtenerFechaHoyLocal()}.xlsx`);
};

function renderizarTodo() {
    renderizarHome();
    renderizarClientes();
    renderizarPerfilCliente();
    renderizarServicios();
    renderizarQuimicos();
    renderizarUsuarios();
    renderizarAgendaYHistorial();
}

document.getElementById('ag-fecha').value = obtenerFechaHoyLocal();
verificarSesion();