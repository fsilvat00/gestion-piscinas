import { supabase, supabaseRegistro } from './supabaseClient.js';

function verificarError(error, contexto) {
    if (error) {
        alert(`Error en ${contexto}: ${error.message}`);
        throw error;
    }
}

export async function obtenerDB() {
    const [resClientes, resServicios, resQuimicos, resAgenda, resPerfiles, resMensajes] = await Promise.all([
        supabase.from('clientes').select('*').order('created_at', { ascending: false }),
        supabase.from('servicios').select('*').order('created_at', { ascending: true }),
        supabase.from('quimicos').select('*').order('created_at', { ascending: true }),
        supabase.from('agenda').select('*').order('fecha', { ascending: true }),
        supabase.from('perfiles').select('*').order('created_at', { ascending: true }),
        supabase.from('mensajes_clientes').select('*').order('created_at', { ascending: false })
    ]);

    return {
        clientes: (resClientes.data || []).map(c => ({
            id: c.id,
            nombre: c.nombre,
            rut: c.rut,
            tipoDocumento: c.tipo_documento,
            telefono: c.telefono,
            direccion: c.direccion,
            diaMantencion: c.dia_mantencion || '',
            valorMantencionNeto: Number(c.valor_mantencion_neto) || 0,
            quimicosIncluidos: Boolean(c.quimicos_incluidos),
            piscina: { volumenM3: c.volumen_m3, revestimiento: c.revestimiento, filtro: c.filtro }
        })),
        servicios: (resServicios.data || []).map(s => ({
            id: s.id,
            nombre: s.nombre,
            valorNeto: Number(s.valor_neto) || 0
        })),
        quimicos: (resQuimicos.data || []).map(q => ({
            id: q.id,
            nombre: q.nombre,
            unidad: q.unidad,
            costoNeto: Number(q.costo_neto) || 0,
            valorNeto: Number(q.valor_neto) || 0,
            stockActual: Number(q.stock_actual) || 0,
            stockMinimo: Number(q.stock_minimo) || 0
        })),
        agenda: (resAgenda.data || []).map(a => ({
            id: a.id,
            fecha: a.fecha,
            hora: a.hora,
            clienteId: a.cliente_id,
            servicioId: a.servicio_id,
            valorServicioNeto: a.valor_servicio_neto !== null && a.valor_servicio_neto !== undefined
                ? Number(a.valor_servicio_neto)
                : null,
            cobrarInsumos: a.cobrar_insumos !== null && a.cobrar_insumos !== undefined
                ? Boolean(a.cobrar_insumos)
                : null,
            estado: a.estado,
            estadoPago: a.estado_pago || 'Pendiente',
            metodoPago: a.metodo_pago || '',
            cloro: a.cloro || '',
            cloroTotal: a.cloro_total || '',
            ph: a.ph || '',
            alcalinidad: a.alcalinidad || '',
            carbonatos: a.carbonatos || '',
            insumosUsados: a.insumos_usados || [],
            notas: a.notas || ''
        })),
        perfiles: resPerfiles.data || [],
        mensajesClientes: (resMensajes.data || []).map(m => ({
            id: m.id,
            clienteId: m.cliente_id,
            mensaje: m.mensaje,
            estado: m.estado || 'Pendiente',
            createdAt: m.created_at
        }))
    };
}

export async function crearClienteDB(c) {
    const { error } = await supabase.from('clientes').insert([{
        nombre: c.nombre,
        rut: c.rut,
        tipo_documento: c.tipoDocumento,
        telefono: c.telefono,
        direccion: c.direccion,
        dia_mantencion: c.diaMantencion || '',
        valor_mantencion_neto: Number(c.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(c.quimicosIncluidos),
        volumen_m3: c.piscina.volumenM3,
        revestimiento: c.piscina.revestimiento,
        filtro: c.piscina.filtro
    }]);
    verificarError(error, 'Guardar Cliente');
}

export async function actualizarClienteDB(id, c) {
    const { error } = await supabase.from('clientes').update({
        nombre: c.nombre,
        rut: c.rut,
        tipo_documento: c.tipoDocumento,
        telefono: c.telefono,
        direccion: c.direccion,
        dia_mantencion: c.diaMantencion || '',
        valor_mantencion_neto: Number(c.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(c.quimicosIncluidos),
        volumen_m3: c.piscina.volumenM3,
        revestimiento: c.piscina.revestimiento,
        filtro: c.piscina.filtro
    }).eq('id', id);
    verificarError(error, 'Actualizar Cliente');
}

export async function eliminarClienteDB(id) {
    const { error } = await supabase.from('clientes').delete().eq('id', id);
    verificarError(error, 'Eliminar Cliente');
}

export async function crearServicioDB(s) {
    const { error } = await supabase.from('servicios').insert([{ nombre: s.nombre, valor_neto: s.valorNeto }]);
    verificarError(error, 'Guardar Servicio');
}

export async function actualizarServicioDB(id, s) {
    const { error } = await supabase.from('servicios').update({ nombre: s.nombre, valor_neto: s.valorNeto }).eq('id', id);
    verificarError(error, 'Actualizar Servicio');
}

export async function eliminarServicioDB(id) {
    const { error } = await supabase.from('servicios').delete().eq('id', id);
    verificarError(error, 'Eliminar Servicio');
}

export async function crearQuimicoDB(q) {
    const { error } = await supabase.from('quimicos').insert([{
        nombre: q.nombre,
        unidad: q.unidad,
        costo_neto: Number(q.costoNeto) || 0,
        valor_neto: Number(q.valorNeto) || 0,
        stock_actual: Number(q.stockActual) || 0,
        stock_minimo: Number(q.stockMinimo) || 0
    }]);
    verificarError(error, 'Guardar Químico');
}

export async function actualizarQuimicoDB(id, q) {
    const { error } = await supabase.from('quimicos').update({
        nombre: q.nombre,
        unidad: q.unidad,
        costo_neto: Number(q.costoNeto) || 0,
        valor_neto: Number(q.valorNeto) || 0,
        stock_actual: Number(q.stockActual) || 0,
        stock_minimo: Number(q.stockMinimo) || 0
    }).eq('id', id);
    verificarError(error, 'Actualizar Químico');
}

export async function actualizarStockQuimicoDB(id, nuevoStock) {
    const { error } = await supabase.from('quimicos').update({
        stock_actual: Math.max(0, Number(nuevoStock) || 0)
    }).eq('id', id);
    verificarError(error, 'Actualizar Stock');
}

export async function eliminarQuimicoDB(id) {
    const { error } = await supabase.from('quimicos').delete().eq('id', id);
    verificarError(error, 'Eliminar Químico');
}

export async function crearAgendaDB(a) {
    const { error } = await supabase.from('agenda').insert([{
        fecha: a.fecha,
        hora: a.hora,
        cliente_id: a.clienteId,
        servicio_id: a.servicioId,
        estado: 'Programado',
        estado_pago: 'Pendiente',
        metodo_pago: ''
    }]);
    verificarError(error, 'Agendar Visita');
}

export async function completarVisitaDB(id, datos) {
    const { error } = await supabase.from('agenda').update({
        estado: 'Completado',
        valor_servicio_neto: Number(datos.valorServicioNeto) || 0,
        cobrar_insumos: Boolean(datos.cobrarInsumos),
        cloro: datos.cloro,
        cloro_total: datos.cloroTotal,
        ph: datos.ph,
        alcalinidad: datos.alcalinidad,
        carbonatos: datos.carbonatos,
        insumos_usados: datos.insumosUsados,
        notas: datos.notas,
        estado_pago: datos.estadoPago,
        metodo_pago: datos.metodoPago
    }).eq('id', id);
    verificarError(error, 'Guardar Visita y Cobros');
}

export async function actualizarPagoVisitaDB(id, estadoPago, metodoPago) {
    const { error } = await supabase.from('agenda').update({
        estado_pago: estadoPago,
        metodo_pago: estadoPago === 'Pagado' ? metodoPago : ''
    }).eq('id', id);
    verificarError(error, 'Actualizar Estado de Pago');
}

export async function eliminarAgendaDB(id) {
    const { error } = await supabase.from('agenda').delete().eq('id', id);
    verificarError(error, 'Eliminar Visita');
}

export async function crearUsuarioDB({ nombre, email, telefono, password, rol }) {
    const { error } = await supabaseRegistro.auth.signUp({
        email,
        password,
        options: { data: { nombre, telefono, rol } }
    });
    verificarError(error, 'Crear Usuario');
}

export async function actualizarPerfilDB(id, { nombre, telefono, rol }) {
    const { error } = await supabase.from('perfiles').update({ nombre, telefono, rol }).eq('id', id);
    verificarError(error, 'Actualizar Usuario');
}

export async function eliminarUsuarioDB(id) {
    const { error } = await supabase.rpc('eliminar_usuario_admin', { target_user_id: id });
    verificarError(error, 'Eliminar Usuario');
}

export async function consultarClientePorRutDB(rut) {
    const { data, error } = await supabase.rpc('consultar_portal_cliente', { rut_buscado: rut });
    if (error) throw error;
    return data;
}

export async function enviarMensajePortalClienteDB(rut, mensaje) {
    const { data, error } = await supabase.rpc('enviar_mensaje_portal_cliente', {
        rut_buscado: rut,
        texto_mensaje: mensaje
    });
    if (error) throw error;
    return data;
}

export async function marcarMensajeAtendidoDB(id) {
    const { error } = await supabase.from('mensajes_clientes').update({ estado: 'Atendido' }).eq('id', id);
    verificarError(error, 'Actualizar Mensaje');
}

export async function eliminarMensajeClienteDB(id) {
    const { error } = await supabase.from('mensajes_clientes').delete().eq('id', id);
    verificarError(error, 'Eliminar Mensaje');
}