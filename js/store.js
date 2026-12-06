import { supabase, supabaseRegistro } from './supabaseClient.js';

function verificarError(error, contexto) {
    if (error) {
        alert(`Error en ${contexto}: ${error.message}`);
        throw error;
    }
}

export async function obtenerDB() {
    const [resClientes, resServicios, resQuimicos, resAgenda, resPerfiles] = await Promise.all([
        supabase.from('clientes').select('*').order('created_at', { ascending: false }),
        supabase.from('servicios').select('*').order('created_at', { ascending: true }),
        supabase.from('quimicos').select('*').order('created_at', { ascending: true }),
        supabase.from('agenda').select('*').order('fecha', { ascending: true }),
        supabase.from('perfiles').select('*').order('created_at', { ascending: true })
    ]);

    return {
        clientes: (resClientes.data || []).map(c => ({
            id: c.id,
            nombre: c.nombre,
            rut: c.rut,
            tipoDocumento: c.tipo_documento,
            telefono: c.telefono,
            direccion: c.direccion,
            piscina: { volumenM3: c.volumen_m3, revestimiento: c.revestimiento, filtro: c.filtro }
        })),
        servicios: (resServicios.data || []).map(s => ({
            id: s.id,
            nombre: s.nombre,
            valorNeto: s.valor_neto
        })),
        quimicos: (resQuimicos.data || []).map(q => ({
            id: q.id,
            nombre: q.nombre,
            unidad: q.unidad,
            valorNeto: q.valor_neto
        })),
        agenda: (resAgenda.data || []).map(a => ({
            id: a.id,
            fecha: a.fecha,
            hora: a.hora,
            clienteId: a.cliente_id,
            servicioId: a.servicio_id,
            estado: a.estado,
            cloro: a.cloro,
            ph: a.ph,
            insumosUsados: a.insumos_usados || [],
            notas: a.notas
        })),
        perfiles: resPerfiles.data || []
    };
}

export async function crearClienteDB(c) {
    const { error } = await supabase.from('clientes').insert([{
        nombre: c.nombre,
        rut: c.rut,
        tipo_documento: c.tipoDocumento,
        telefono: c.telefono,
        direccion: c.direccion,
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
    const { error } = await supabase.from('quimicos').insert([{ nombre: q.nombre, unidad: q.unidad, valor_neto: q.valorNeto }]);
    verificarError(error, 'Guardar Químico');
}

export async function actualizarQuimicoDB(id, q) {
    const { error } = await supabase.from('quimicos').update({ nombre: q.nombre, unidad: q.unidad, valor_neto: q.valorNeto }).eq('id', id);
    verificarError(error, 'Actualizar Químico');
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
        estado: 'Programado'
    }]);
    verificarError(error, 'Agendar Visita');
}

export async function completarVisitaDB(id, datos) {
    const { error } = await supabase.from('agenda').update({
        estado: 'Completado',
        cloro: datos.cloro,
        ph: datos.ph,
        insumos_usados: datos.insumosUsados,
        notas: datos.notas
    }).eq('id', id);
    verificarError(error, 'Completar Visita');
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