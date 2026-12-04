import { supabase } from './supabaseClient.js';
import { obtenerDB, crearClienteDB, crearServicioDB, crearQuimicoDB, crearAgendaDB, completarVisitaDB } from './store.js';
import { calcularTributario, formatearCLP } from './iva.js';

let db = { clientes: [], servicios: [], quimicos: [], agenda: [] };
let visitaActivaId = null;

async function verificarSesion() {
    const { data: { session } } = await supabase.auth.getSession();
    const pantallaLogin = document.getElementById('pantalla-login');
    if (session) {
        pantallaLogin.classList.add('hidden');
        await recargarDatos();
    } else {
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

async function recargarDatos() {
    db = await obtenerDB();
    renderizarTodo();
}

const secciones = ['agenda', 'clientes', 'servicios', 'quimicos', 'historial'];

window.cambiarVista = (vista) => {
    secciones.forEach(s => {
        document.getElementById(`vista-${s}`).classList.toggle('hidden', s !== vista);
        const btn = document.getElementById(`nav-${s}`);
        btn.classList.toggle('bg-sky-600', s === vista);
        btn.classList.toggle('text-white', s === vista);
        btn.classList.toggle('text-slate-600', s !== vista);
    });
    renderizarTodo();
};

function normalizarTelefonoChile(telefono) {
    let limpio = (telefono || '').replace(/\D/g, '');
    if (limpio.length === 9 && limpio.startsWith('9')) {
        limpio = '56' + limpio;
    } else if (limpio.length === 8) {
        limpio = '569' + limpio;
    }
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
                  `Saludos, *AquaGestión*.`;
    } else {
        mensaje = `Hola *${cli.nombre}*, te recordamos tu visita de mantención de piscina programada:\n\n` +
                  `• *Fecha:* ${item.fecha}\n` +
                  `• *Hora:* ${item.hora} hrs\n` +
                  `• *Servicio:* ${srv.nombre}\n` +
                  `• *Dirección:* ${cli.direccion}\n\n` +
                  `Por favor confírmanos disponibilidad de acceso. Saludos, *AquaGestión*.`;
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

function renderizarClientes() {
    document.getElementById('tabla-clientes').innerHTML = db.clientes.map(c => `
        <tr class="border-b hover:bg-slate-50">
            <td class="p-3 font-medium text-slate-800">${c.nombre}<br><span class="text-xs text-slate-500">${c.rut} • ${c.tipoDocumento}</span></td>
            <td class="p-3 text-sm text-slate-600">${c.direccion}<br><span class="text-xs text-sky-600">${c.telefono}</span></td>
            <td class="p-3 text-sm text-slate-600">${c.piscina.volumenM3} m³ • ${c.piscina.revestimiento} (${c.piscina.filtro})</td>
        </tr>
    `).join('');

    document.getElementById('ag-cliente').innerHTML = db.clientes.map(c =>
        `<option value="${c.id}">${c.nombre} (${c.tipoDocumento})</option>`
    ).join('');
}

function renderizarServicios() {
    document.getElementById('tabla-servicios').innerHTML = db.servicios.map(s => {
        const trib = calcularTributario(s.valorNeto, false);
        return `
            <tr class="border-b hover:bg-slate-50">
                <td class="p-3 font-medium text-slate-800">${s.nombre}</td>
                <td class="p-3 text-right text-slate-600">${formatearCLP(trib.neto)}</td>
                <td class="p-3 text-right text-amber-600">${formatearCLP(trib.iva)}</td>
                <td class="p-3 text-right font-bold text-slate-900">${formatearCLP(trib.total)}</td>
            </tr>
        `;
    }).join('');

    document.getElementById('ag-servicio').innerHTML = db.servicios.map(s => {
        const trib = calcularTributario(s.valorNeto, false);
        return `<option value="${s.id}">${s.nombre} — ${formatearCLP(trib.total)} c/IVA</option>`;
    }).join('');
}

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
            </tr>
        `;
    }).join('');
}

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

    listaAgenda.innerHTML = db.agenda.map(item => {
        const cli = db.clientes.find(c => c.id === item.clienteId) || { nombre: 'Desconocido', tipoDocumento: '-' };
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
                        <span class="text-sm font-semibold text-slate-700">${item.fecha} • ${item.hora}</span>
                    </div>
                    <h4 class="font-bold text-slate-900 mt-1">${cli.nombre}</h4>
                    <p class="text-sm text-slate-600">${srv.nombre}</p>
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
    }).join('');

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
    await crearClienteDB({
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
    });
    e.target.reset();
    await recargarDatos();
});

document.getElementById('form-servicio').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { neto } = calcularTributario(document.getElementById('srv-valor').value, document.getElementById('srv-incluye-iva').checked);
    await crearServicioDB({ nombre: document.getElementById('srv-nombre').value, valorNeto: neto });
    e.target.reset();
    await recargarDatos();
});

document.getElementById('form-quimico').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { neto } = calcularTributario(document.getElementById('quim-valor').value, document.getElementById('quim-incluye-iva').checked);
    await crearQuimicoDB({
        nombre: document.getElementById('quim-nombre').value,
        unidad: document.getElementById('quim-unidad').value,
        valorNeto: neto
    });
    e.target.reset();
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
    document.getElementById('ag-fecha').value = new Date().toISOString().split('T')[0];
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

    XLSX.writeFile(wb, `AquaGestion_Reporte_${new Date().toISOString().split('T')[0]}.xlsx`);
};

function renderizarTodo() {
    renderizarClientes();
    renderizarServicios();
    renderizarQuimicos();
    renderizarAgendaYHistorial();
}

document.getElementById('ag-fecha').value = new Date().toISOString().split('T')[0];
verificarSesion();