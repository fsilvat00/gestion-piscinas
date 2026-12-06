import { supabase } from './supabaseClient.js';
import {
    obtenerDB,
    crearClienteDB, actualizarClienteDB, eliminarClienteDB,
    crearServicioDB, actualizarServicioDB, eliminarServicioDB,
    crearQuimicoDB, actualizarQuimicoDB, eliminarQuimicoDB,
    crearAgendaDB, completarVisitaDB, eliminarAgendaDB,
    crearUsuarioDB, actualizarPerfilDB, eliminarUsuarioDB,
    consultarClientePorRutDB
} from './store.js';
import { calcularTributario, formatearCLP } from './iva.js';

let db = { clientes: [], servicios: [], quimicos: [], agenda: [], perfiles: [] };
let visitaActivaId = null;
let usuarioActualId = null;
let usuarioActualEmail = null;
let perfilActivo = null;
let esAdmin = false;

function obtenerFechaHoyLocal() {
    const hoy = new Date();
    const y = hoy.getFullYear();
    const m = String(hoy.getMonth() + 1).padStart(2, '0');
    const d = String(hoy.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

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

document.getElementById('form-portal-cliente').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-consultar-rut');
    const errEl = document.getElementById('portal-error');
    const rut = document.getElementById('portal-rut').value.trim();

    btn.disabled = true;
    btn.textContent = 'Buscando...';
    errEl.classList.add('hidden');

    try {
        const res = await consultarClientePorRutDB(rut);
        if (!res || !res.ok) {
            errEl.textContent = (res && res.mensaje) || 'No se encontraron datos para ese RUT.';
            errEl.classList.remove('hidden');
            return;
        }

        const c = res.cliente;
        const visitas = res.visitas || [];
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
                    Solicitar Contacto por WhatsApp
                </button>
            </div>

            <div class="space-y-3">
                <h3 class="font-bold text-slate-800 text-sm">Visitas Programadas e Historial Técnico</h3>
                ${!visitas.length ? '<p class="bg-white p-4 rounded-xl border text-xs text-slate-500">Aún no hay visitas registradas.</p>' : visitas.map(v => `
                    <div class="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-1">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-bold px-2 py-0.5 rounded-full ${v.estado === 'Completado' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">${v.estado}</span>
                            <span class="text-xs font-semibold text-slate-600">${v.fecha} • ${v.hora} hrs</span>
                        </div>
                        <div class="font-semibold text-sm text-slate-900">${v.servicio}</div>
                        ${v.estado === 'Completado' ? `
                            <div class="text-xs text-slate-600">Cloro Libre: <strong>${v.cloro}</strong> | pH: <strong>${v.ph}</strong></div>
                            <div class="text-xs italic text-slate-500">${v.notas || ''}</div>
                        ` : '<div class="text-xs text-slate-500">Visita agendada próxima</div>'}
                    </div>
                `).join('')}
            </div>
        `;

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
    db = await obtenerDB();
    perfilActivo = db.perfiles.find(
        p => p.id === usuarioActualId || (p.email || '').toLowerCase() === usuarioActualEmail
    ) || null;
    esAdmin = perfilActivo ? perfilActivo.rol === 'admin' : false;
    document.getElementById('nav-usuarios').classList.toggle('hidden', !esAdmin);
    document.getElementById('badge-rol').textContent = esAdmin ? 'Admin' : 'Técnico';
    renderizarTodo();
}

const secciones = ['home', 'agenda', 'clientes', 'servicios', 'quimicos', 'historial', 'usuarios'];

window.cambiarVista = (vista) => {
    secciones.forEach(s => {
        document.getElementById(`vista-${s}`).classList.toggle('hidden', s !== vista);
        const btn = document.getElementById(`nav-${s}`);
        if (btn) {
            btn.classList.toggle('bg-sky-600', s === vista);
            btn.classList.toggle('text-white', s === vista);
            btn.classList.toggle('text-slate-600', s !== vista);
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
    const costos = calcularTotalVisita(item);
    const firmaContacto = perfilActivo
        ? `${perfilActivo.nombre}${perfilActivo.telefono ? ` (${perfilActivo.telefono})` : ''}`
        : 'AquaGestión';
    let mensaje = '';

    if (item.estado === 'Completado') {
        const insumosTxt = formatearInsumosTexto(item.insumosUsados);
        mensaje = `Hola *${cli.nombre}*, te enviamos el reporte técnico de tu visita de hoy (${item.fecha}):\n\n` +
                  `• *Servicio:* ${srv.nombre}\n` +
                  `• *Cloro Libre:* ${item.cloro}\n` +
                  `• *Nivel pH:* ${item.ph}\n` +
                  `• *Insumos aplicados:* ${insumosTxt}\n` +
                  `• *Observaciones:* ${item.notas}\n\n` +
                  `*Resumen (${cli.tipoDocumento}):*\n` +
                  `Neto: ${formatearCLP(costos.neto)} | IVA: ${formatearCLP(costos.iva)}\n` +
                  `*Total: ${formatearCLP(costos.total)}*\n\n` +
                  `Saludos, *${firmaContacto}* — *AquaGestión*.`;
    } else {
        mensaje = `Hola *${cli.nombre}*, te recordamos tu visita de mantención de piscina programada:\n\n` +
                  `• *Fecha:* ${item.fecha}\n` +
                  `• *Hora:* ${item.hora} hrs\n` +
                  `• *Servicio:* ${srv.nombre}\n` +
                  `• *Dirección:* ${cli.direccion}\n\n` +
                  `Por favor confírmanos disponibilidad de acceso. Saludos, *${firmaContacto}* — *AquaGestión*.`;
    }

    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`, '_blank');
};

function calcularTotalVisita(item) {
    const srv = db.servicios.find(s => s.id === item.servicioId) || { valorNeto: 0 };
    const netoInsumos = (item.insumosUsados || []).reduce((acc, u) => {
        const q = db.quimicos.find(itemQ => itemQ.id === u.quimicoId);
        return acc + (q ? q.valorNeto * u.cantidad : 0);
    }, 0);
    return {
        netoServicio: srv.valorNeto,
        netoInsumos,
        ...calcularTributario(srv.valorNeto + netoInsumos, false)
    };
}

function crearTarjetaVisitaHTML(item, mostrarDireccion = false) {
    const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: 'Desconocido', tipoDocumento: '-', direccion: '' };
    const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: 'Servicio', valorNeto: 0 };
    const costos = calcularTotalVisita(item);
    const esCompletado = item.estado === 'Completado';

    return `
        <div class="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between gap-4">
            <div>
                <div class="flex items-center gap-2">
                    <span class="text-xs font-bold px-2.5 py-0.5 rounded-full ${esCompletado ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
                        ${item.estado}
                    </span>
                    <span class="text-sm font-semibold text-slate-700">${item.fecha} • ${item.hora} hrs</span>
                </div>
                <h4 class="font-bold text-slate-900 mt-1">${cli.nombre}</h4>
                <p class="text-sm text-slate-600">${srv.nombre}${mostrarDireccion && cli.direccion ? ` — <span class="text-slate-500">${cli.direccion}</span>` : ''}</p>
                <p class="text-xs text-slate-500 mt-1">
                    Servicio: ${formatearCLP(costos.netoServicio)} + Insumos: ${formatearCLP(costos.netoInsumos)} | 
                    IVA (19%): ${formatearCLP(costos.iva)} | <strong>Total: ${formatearCLP(costos.total)}</strong> (${cli.tipoDocumento})
                </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
                ${!esCompletado ? `
                    <button onclick="enviarWhatsAppVisita('${item.id}')" class="bg-green-50 hover:bg-green-100 text-green-700 border border-green-300 text-sm px-3 py-2 rounded-lg font-medium">
                        Avisar WhatsApp
                    </button>
                    <button onclick="abrirModalVisita('${item.id}')" class="bg-emerald-600 hover:bg-emerald-700 text-white text-sm px-3 py-2 rounded-lg font-medium">
                        Registrar Visita e Insumos
                    </button>
                    <button onclick="eliminarVisita('${item.id}')" class="text-xs text-red-600 hover:underline px-2 py-2">
                        Eliminar
                    </button>
                ` : `
                    <div class="text-xs text-right text-slate-600 bg-slate-50 p-2.5 rounded-lg border max-w-xs">
                        <div>Cloro: <strong>${item.cloro}</strong> | pH: <strong>${item.ph}</strong></div>
                        <div class="text-sky-700 font-medium mt-0.5">${formatearInsumosTexto(item.insumosUsados)}</div>
                        <div class="italic text-slate-500 mt-0.5">${item.notas}</div>
                    </div>
                    <button onclick="enviarWhatsAppVisita('${item.id}')" class="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-2 rounded-lg font-medium">
                        Enviar Reporte WA
                    </button>
                `}
            </div>
        </div>
    `;
}

function renderizarHome() {
    const fechaHoy = obtenerFechaHoyLocal();
    const citasHoy = db.agenda
        .filter(item => item.fecha === fechaHoy)
        .sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));

    const pendientes = citasHoy.filter(c => c.estado !== 'Completado').length;
    const completadas = citasHoy.filter(c => c.estado === 'Completado').length;

    const fechaLegible = new Date().toLocaleDateString('es-CL', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
    document.getElementById('subtitulo-hoy').textContent = fechaLegible.charAt(0).toUpperCase() + fechaLegible.slice(1);
    document.getElementById('resumen-hoy').textContent = `${citasHoy.length} citas hoy (${pendientes} pendientes • ${completadas} completadas)`;

    const contenedor = document.getElementById('lista-citas-hoy');
    if (!citasHoy.length) {
        contenedor.innerHTML = `
            <div class="bg-white p-8 rounded-xl border border-slate-200 text-center space-y-2">
                <p class="font-medium text-slate-700">No hay visitas programadas para hoy.</p>
                <p class="text-xs text-slate-500">Puedes agendar una nueva visita o revisar las próximas fechas en Calendario.</p>
            </div>
        `;
        return;
    }

    contenedor.innerHTML = citasHoy.map(item => crearTarjetaVisitaHTML(item, true)).join('');
}

function renderizarClientes() {
    document.getElementById('tabla-clientes').innerHTML = db.clientes.map(c => `
        <tr class="border-b hover:bg-slate-50">
            <td class="p-3 font-medium text-slate-800">${c.nombre}<br><span class="text-xs text-slate-500">${c.rut} • ${c.tipoDocumento}</span></td>
            <td class="p-3 text-sm text-slate-600">${c.direccion}<br><span class="text-xs text-sky-600">${c.telefono}</span></td>
            <td class="p-3 text-sm text-slate-600">${c.piscina.volumenM3} m³ • ${c.piscina.revestimiento} (${c.piscina.filtro})</td>
            <td class="p-3 text-right space-x-2">
                <button onclick="editarCliente('${c.id}')" class="text-xs text-sky-600 hover:underline font-medium">Editar</button>
                <button onclick="eliminarCliente('${c.id}')" class="text-xs text-red-600 hover:underline font-medium">Eliminar</button>
            </td>
        </tr>
    `).join('');

    document.getElementById('ag-cliente').innerHTML = db.clientes.map(c =>
        `<option value="${c.id}">${c.nombre} (${c.tipoDocumento})</option>`
    ).join('');
}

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
        return `<option value="${s.id}">${s.nombre} — ${formatearCLP(trib.total)} c/IVA</option>`;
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
    document.getElementById('titulo-form-servicio').textContent = 'Catálogo de Servicios y Cálculo de IVA (19%)';
    document.getElementById('btn-submit-srv').textContent = 'Agregar Servicio';
    document.getElementById('btn-cancelar-srv').classList.add('hidden');
};

window.eliminarServicio = async (id) => {
    if (!confirm('¿Eliminar este servicio del catálogo?')) return;
    await eliminarServicioDB(id);
    await recargarDatos();
};

function renderizarQuimicos() {
    document.getElementById('tabla-quimicos').innerHTML = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        return `
            <tr class="border-b hover:bg-slate-50">
                <td class="p-3 font-medium text-slate-800">${q.nombre}</td>
                <td class="p-3 text-sm text-slate-600">${q.unidad}</td>
                <td class="p-3 text-right text-slate-600">${formatearCLP(trib.neto)}</td>
                <td class="p-3 text-right text-amber-600">${formatearCLP(trib.iva)}</td>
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
    document.getElementById('quim-valor').value = q.valorNeto;
    document.getElementById('quim-incluye-iva').checked = false;

    document.getElementById('titulo-form-quimico').textContent = 'Editando Químico / Insumo';
    document.getElementById('btn-submit-quim').textContent = 'Actualizar Insumo';
    document.getElementById('btn-cancelar-quim').classList.remove('hidden');
};

window.cancelarEdicionQuimico = () => {
    document.getElementById('form-quimico').reset();
    document.getElementById('quim-id').value = '';
    document.getElementById('titulo-form-quimico').textContent = 'Agregar Químico o Insumo';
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

    listaAgenda.innerHTML = db.agenda.map(item => crearTarjetaVisitaHTML(item, false)).join('');

    const completados = db.agenda.filter(i => i.estado === 'Completado');
    let sumaNeto = 0, sumaIva = 0, sumaTotal = 0;

    tablaHistorial.innerHTML = completados.map(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: '-', tipoDocumento: '-' };
        const srv = db.servicios.find(s => s.id === item.servicioId) || { nombre: '-', valorNeto: 0 };
        const costos = calcularTotalVisita(item);
        sumaNeto += costos.neto;
        sumaIva += costos.iva;
        sumaTotal += costos.total;

        return `
            <tr class="border-b hover:bg-slate-50 text-sm">
                <td class="p-3">${item.fecha}</td>
                <td class="p-3 font-medium">${cli.nombre} <span class="text-xs text-slate-400">(${cli.tipoDocumento})</span></td>
                <td class="p-3">
                    <div>${srv.nombre}</div>
                    <div class="text-xs text-sky-700">${formatearInsumosTexto(item.insumosUsados)}</div>
                    <div class="text-xs text-slate-500">Cloro: ${item.cloro} | pH: ${item.ph} — ${item.notas}</div>
                </td>
                <td class="p-3 text-right">${formatearCLP(costos.neto)}</td>
                <td class="p-3 text-right text-amber-600">${formatearCLP(costos.iva)}</td>
                <td class="p-3 text-right font-bold">${formatearCLP(costos.total)}</td>
            </tr>
        `;
    }).join('');

    document.getElementById('resumen-tributario').innerHTML = `
        <div class="flex flex-wrap gap-6 items-center">
            <span>Neto Acumulado: <strong>${formatearCLP(sumaNeto)}</strong></span>
            <span>IVA Débito (19%): <strong class="text-amber-600">${formatearCLP(sumaIva)}</strong></span>
            <span>Total Facturado: <strong class="text-emerald-700">${formatearCLP(sumaTotal)}</strong></span>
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

window.abrirModalVisita = (id) => {
    visitaActivaId = id;
    document.getElementById('modal-lista-insumos').innerHTML = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        return `
            <div class="flex items-center justify-between gap-2 text-sm border-b pb-2">
                <div>
                    <div class="font-medium text-slate-800">${q.nombre}</div>
                    <div class="text-xs text-slate-500">${formatearCLP(trib.neto)} neto / ${q.unidad}</div>
                </div>
                <input type="number" min="0" step="0.5" value="0" data-quimico-id="${q.id}" class="input-insumo-cant border rounded-lg w-20 px-2 py-1 text-right">
            </div>
        `;
    }).join('');
    document.getElementById('modal-visita').classList.remove('hidden');
};

window.cerrarModalVisita = () => {
    visitaActivaId = null;
    document.getElementById('modal-visita').classList.add('hidden');
};

document.getElementById('form-completar-visita').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!visitaActivaId) return;

    const insumosUsados = [];
    document.querySelectorAll('.input-insumo-cant').forEach(input => {
        const cantidad = Number(input.value);
        if (cantidad > 0) insumosUsados.push({ quimicoId: input.dataset.quimicoId, cantidad });
    });

    await completarVisitaDB(visitaActivaId, {
        cloro: document.getElementById('vis-cloro').value,
        ph: document.getElementById('vis-ph').value,
        notas: document.getElementById('vis-notas').value,
        insumosUsados
    });

    cerrarModalVisita();
    await recargarDatos();
});

document.getElementById('form-cliente').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cli-id').value;
    const datos = {
        nombre: document.getElementById('cli-nombre').value,
        rut: document.getElementById('cli-rut').value,
        tipoDocumento: document.getElementById('cli-doc').value,
        telefono: document.getElementById('cli-tel').value,
        direccion: document.getElementById('cli-dir').value,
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
        valorNeto: neto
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
        servicioId: document.getElementById('ag-servicio').value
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
            Cloro: item.cloro,
            pH: item.ph,
            Neto_CLP: costos.neto,
            IVA_19_CLP: costos.iva,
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
        Volumen_m3: c.piscina.volumenM3,
        Revestimiento: c.piscina.revestimiento,
        Filtro: c.piscina.filtro
    }));

    const datosQuimicos = db.quimicos.map(q => {
        const trib = calcularTributario(q.valorNeto, false);
        return {
            Insumo: q.nombre,
            Unidad: q.unidad,
            Neto_CLP: trib.neto,
            IVA_19_CLP: trib.iva,
            Total_Bruto_CLP: trib.total
        };
    });

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosHistorial), 'Historial_y_IVA');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosClientes), 'Clientes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosQuimicos), 'Quimicos_Insumos');

    XLSX.writeFile(wb, `AquaGestion_Reporte_${obtenerFechaHoyLocal()}.xlsx`);
};

function renderizarTodo() {
    renderizarHome();
    renderizarClientes();
    renderizarServicios();
    renderizarQuimicos();
    renderizarUsuarios();
    renderizarAgendaYHistorial();
}

document.getElementById('ag-fecha').value = obtenerFechaHoyLocal();
verificarSesion();