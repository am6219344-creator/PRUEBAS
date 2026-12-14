/* =====================================================================
   INORDER - EQUIPO CONTABLE · Exportador PLAME · script.js
   1. Configuración de la conexión (lo completa el cuaderno de Colab)
   2. Utilidades generales
   3. Capa de datos (Supabase)
   4. Guardado automático de correcciones y configuración
   5. Motor del exportador PLAME (lógica original del artefacto)
   6. Panel principal · 7. Empresas (con color) · 8. Historial
   8b. Códigos PDT PLAME por empresa · 8c. Validación SUNAT (con TXT de consulta masiva)
   8d. Sugerencias · 8e. Comentarios y recomendaciones por periodo
   9. Configuración
   10. Sesión, navegación e inicio
   ===================================================================== */
(function(){
"use strict";

/* ---------- 1. Configuración de la conexión ----------
   La URL del proyecto y la clave PÚBLICA de Supabase ("publishable key",
   sb_publishable_..., o la antigua "anon key") pueden estar en el código:
   están hechas para usarse en el navegador. La seguridad la dan el inicio
   de sesión y las reglas RLS de la base de datos (supabase_setup.sql).
   NUNCA pongas aquí la clave secreta (sb_secret_... o "service_role"). */
const SUPABASE_URL="https://pwqiamalfnxayzdafujk.supabase.co";
const SUPABASE_ANON_KEY="sb_publishable_w6hgxO6LkFiNZ7tndLHfzw_ZPvrTROY";
const APP_VERSION="11.0.0";

/* ---------- 2. Utilidades generales ---------- */
const MESES_UI=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Setiembre","Octubre","Noviembre","Diciembre"];
const q=s=>document.querySelector(s);
const qa=s=>[...document.querySelectorAll(s)];
const escH=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>(Math.round((+v||0)*100)/100).toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});
const p2=n=>String(n).padStart(2,"0");
const perLabel=p=>p&&p.length===6?`${MESES_UI[+p.slice(4)-1]} ${p.slice(0,4)}`:"—";
const perCorto=p=>p&&p.length===6?`${p.slice(4)}/${p.slice(0,4)}`:"—";
const fechaHora=iso=>{if(!iso)return "—";const d=new Date(iso);return isNaN(d)?"—":d.toLocaleString("es-PE",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})};
function rucValido(r){if(!/^\d{11}$/.test(r))return false;const f=[5,4,3,2,7,6,5,4,3,2];let s=0;for(let i=0;i<10;i++)s+=(+r[i])*f[i];let d=11-(s%11);if(d===10)d=0;if(d===11)d=1;return d===+r[10]}
function aviso(msg){const t=q("#toast");t.textContent=msg;t.hidden=false;clearTimeout(aviso._t);aviso._t=setTimeout(()=>t.hidden=true,3200)}
function prefs(){try{return JSON.parse(localStorage.getItem("plame-web-prefs")||"{}")}catch(e){return {}}}
function setPref(k,v){const p=prefs();p[k]=v;try{localStorage.setItem("plame-web-prefs",JSON.stringify(p))}catch(e){}}
function descargar(blob,nombre){const u=URL.createObjectURL(blob);const a=document.createElement("a");a.href=u;a.download=nombre;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)}
function confirmar(titulo,texto,boton){
  const d=q("#dlgConfirm");q("#dlgConfTitulo").textContent=titulo;q("#dlgConfTexto").textContent=texto;q("#dlgConfSi").textContent=boton||"Eliminar";
  return new Promise(res=>{d.returnValue="";d.addEventListener("close",()=>res(d.returnValue==="si"),{once:true});d.showModal()});
}
function marcarError(form,campo,msg){
  const el=form.querySelector(`[data-err="${campo}"]`);if(!el)return;
  const inp=el.parentElement.querySelector("input,select");
  if(msg){el.textContent=msg;el.hidden=false;if(inp)inp.setAttribute("aria-invalid","true")}
  else{el.hidden=true;el.textContent="";if(inp)inp.removeAttribute("aria-invalid")}
}
function limpiarErrores(form){form.querySelectorAll("[data-err]").forEach(el=>marcarError(form,el.dataset.err,""))}
function mensajeError(err){
  const m=String((err&&(err.message||err.error_description))||err||"");
  if(/Failed to fetch|NetworkError|network/i.test(m))return "No hay conexión con la base de datos. Revisa tu internet; si funciona, puede que Supabase haya pausado el proyecto por no usarse en 7 días (entra a supabase.com → tu proyecto → Restore project).";
  if(/JWT|token|session/i.test(m))return "Tu sesión venció. Vuelve a iniciar sesión.";
  if(/relation .* does not exist|schema cache|Could not find the table/i.test(m))return "Las tablas no existen todavía: ejecuta supabase_setup.sql en Supabase.";
  if(/permission denied|row-level security/i.test(m))return "Tu usuario no tiene permiso para esta acción.";
  if(/duplicate key/i.test(m))return "Ya existe un registro con esos datos.";
  return m||"Ocurrió un error inesperado.";
}

/* Colores por empresa: el color guardado en la tabla «empresas»; si aún no
   tiene uno, se usa un color fijo calculado a partir del RUC. */
const PALETA=["#0f766e","#2563eb","#7c3aed","#db2777","#ea580c","#ca8a04","#16a34a","#0891b2","#9333ea","#dc2626","#4f46e5","#65a30d","#c2410c","#0d9488","#be185d","#1d4ed8"];
const esColor=c=>/^#[0-9a-f]{6}$/i.test(String(c||""));
function colorDe(e){if(e&&esColor(e.color))return e.color.toLowerCase();let h=0;for(const ch of String(e&&e.ruc||""))h=(h*31+ch.charCodeAt(0))>>>0;return PALETA[h%PALETA.length]}
const colorRuc=ruc=>colorDe(DB.empresas.find(e=>e.ruc===ruc)||{ruc});
function textoSobre(hex){const n=parseInt(String(hex).slice(1),16),r=n>>16&255,g=n>>8&255,b=n&255;return (0.299*r+0.587*g+0.114*b)>160?"#10201d":"#ffffff"}
const punto=(c,t)=>`<span class="dot" style="--c:${c}"${t?` title="${escH(t)}"`:""}></span>`;

/* ---------- 3. Capa de datos (Supabase) ---------- */
const configurado=/^https:\/\//.test(SUPABASE_URL)&&!SUPABASE_URL.includes("__")&&SUPABASE_ANON_KEY.length>20&&!SUPABASE_ANON_KEY.includes("__");
let sb=null;
async function traerTodo(tabla,cols,orden){
  const out=[];const paso=1000;
  for(let desde=0;;desde+=paso){
    let qy=sb.from(tabla).select(cols).range(desde,desde+paso-1);if(orden)qy=qy.order(orden);
    const {data,error}=await qy;if(error)throw error;out.push(...data);if(data.length<paso)break;
  }
  return out;
}
const empDeFila=r=>{const lv=r.jornada_lv==null?null:+r.jornada_lv,sab=r.jornada_sab==null?null:+r.jornada_sab;
  return {ruc:r.ruc,nombre:r.nombre,alias:r.alias||"",lv,sab,porDefinir:lv==null,base31:!!r.base31,reglaBrutoVac:!!r.regla_bruto_vac,activa:r.activa!==false,color:esColor(r.color)?r.color.toLowerCase():null,logo:r.logo_path||null,igvJusto:!!r.igv_justo,regimen:r.regimen||"",conTrab:r.con_trabajadores!==false,agRet:!!r.agente_retencion,agPer:!!r.agente_percepcion,remype:!!r.remype,responsable:r.responsable||"",cNombre:r.contacto_nombre||"",cCorreo:r.contacto_correo||"",cTel:r.contacto_telefono||"",actualizado:r.actualizado_en}};
const filaDeEmp=e=>({ruc:e.ruc,nombre:e.nombre,alias:e.alias||"",jornada_lv:e.lv,jornada_sab:e.sab,base31:!!e.base31,regla_bruto_vac:!!e.reglaBrutoVac,activa:e.activa!==false,...(DB.v2?{color:esColor(e.color)?e.color.toLowerCase():null}:{}),...(DB.v10?{igv_justo:!!e.igvJusto}:{}),...(DB.v11?{regimen:e.regimen||"",con_trabajadores:e.conTrab!==false,agente_retencion:!!e.agRet,agente_percepcion:!!e.agPer,remype:!!e.remype,responsable:e.responsable||"",contacto_nombre:e.cNombre||"",contacto_correo:e.cCorreo||"",contacto_telefono:e.cTel||""}:{})});

/* Datos en memoria compartidos por todas las secciones */
const DB={empresas:[],exportaciones:[],codigos:[],sugerencias:[],notas:[],validaciones:new Map(),user:null,v2:false,v3:false,v4:false,v5:false,v6:false,v7:false,admin:false};
let ENGINE=null;

/* ---------- 4. Guardado automático ----------
   El motor llama a save() cada vez que cambia algo. Aquí se compara con la
   última versión guardada y solo se envían a Supabase las diferencias. */
const snap={cfg:{},per:{}};
let engineS=null,saveTimer=null,flushing=false,again=false,pendienteAlta=Promise.resolve(),hayError=false;
const VACIO=JSON.stringify({o:null,r:null});
function estadoGuardado(s,txt){const el=q("#saveState");el.dataset.s=s;el.textContent=txt}
function programarGuardado(S){engineS=S;estadoGuardado("saving","Guardando…");clearTimeout(saveTimer);saveTimer=setTimeout(guardarAhora,700)}
function hayCambios(){
  if(!engineS)return false;
  for(const r in engineS.settingsBy)if(JSON.stringify(engineS.settingsBy[r])!==snap.cfg[r])return true;
  const ks=new Set([...Object.keys(engineS.over),...Object.keys(engineS.rh),...Object.keys(snap.per)]);
  for(const k of ks)if(JSON.stringify({o:engineS.over[k]??null,r:engineS.rh[k]??null})!==(snap.per[k]??VACIO))return true;
  return false;
}
async function guardarAhora(){
  clearTimeout(saveTimer);
  if(!engineS||!sb)return;
  if(flushing){again=true;return}
  flushing=true;hayError=false;
  try{
    await pendienteAlta;
    const existe=r=>DB.empresas.some(e=>e.ruc===r);
    for(const ruc of Object.keys(engineS.settingsBy)){
      if(!existe(ruc))continue;
      const j=JSON.stringify(engineS.settingsBy[ruc]);if(j===snap.cfg[ruc])continue;
      const {error}=await sb.from("configuracion_empresa").upsert({ruc,ajustes:JSON.parse(j)},{onConflict:"ruc"});
      if(error)throw error;snap.cfg[ruc]=j;
    }
    const ks=new Set([...Object.keys(engineS.over),...Object.keys(engineS.rh),...Object.keys(snap.per)]);
    for(const k of ks){
      const i=k.lastIndexOf("-");const ruc=k.slice(0,i),periodo=k.slice(i+1);
      if(!existe(ruc)||!/^\d{6}$/.test(periodo))continue;
      const v={o:engineS.over[k]??null,r:engineS.rh[k]??null};const j=JSON.stringify(v);
      if(j===(snap.per[k]??VACIO))continue;
      const vacio=v.r==null&&(v.o==null||!Object.keys(v.o).length);
      const {error}=vacio
        ?await sb.from("ajustes_periodo").delete().eq("ruc",ruc).eq("periodo",periodo)
        :await sb.from("ajustes_periodo").upsert({ruc,periodo,correcciones:v.o,recibos:v.r},{onConflict:"ruc,periodo"});
      if(error)throw error;
      if(vacio)delete snap.per[k];else snap.per[k]=j;
    }
  }catch(err){
    hayError=true;estadoGuardado("error","Sin guardar · reintentando");aviso("No se pudieron guardar los cambios: "+mensajeError(err));
    clearTimeout(saveTimer);saveTimer=setTimeout(guardarAhora,8000);
  }finally{
    flushing=false;
    if(again){again=false;guardarAhora()}
    else if(!hayError)estadoGuardado("ok","Todo guardado");
  }
}
function olvidarSnapshot(ruc){delete snap.cfg[ruc];for(const k of Object.keys(snap.per))if(k.startsWith(ruc+"-"))delete snap.per[k]}
window.addEventListener("beforeunload",e=>{if(hayCambios()){guardarAhora();e.preventDefault();e.returnValue=""}});

/* Alta automática de una empresa nueva detectada en el Excel por su RUC */
function altaDesdeExcel(ruc){
  const e={ruc,nombre:`RUC ${ruc}`,alias:"",lv:null,sab:null,porDefinir:true,base31:false,reglaBrutoVac:false,activa:true,nueva:true,color:null};e.color=colorLibre();
  DB.empresas.push(e);
  pendienteAlta=(async()=>{
    const {error}=await sb.from("empresas").insert(filaDeEmp(e));
    if(error)aviso("No se pudo registrar la empresa nueva: "+mensajeError(error));
    else{aviso(`Se registró la empresa RUC ${ruc}. Completa su razón social, jornada y color en «Empresas».`);renderEmpresas();renderPanel();renderFiltrosCodigos()}
  })();
  return e;
}

/* Registro del ZIP descargado en el historial */
async function registrarExportacion(r){
  const fila={ruc:r.ruc,empresa:r.empresa,periodo:r.periodo,trabajadores:r.trabajadores,ingresos:r.ingresos,renta_quinta:r.quinta,recibos:r.recibos,observaciones:r.observaciones,archivo:r.archivo,...(DB.v2?{codigos_usados:r.codigos||[]}:{})};
  const {data,error}=await sb.from("exportaciones").upsert(fila,{onConflict:"ruc,periodo"}).select().single();
  if(error){aviso("ZIP descargado, pero no se pudo registrar en el historial: "+mensajeError(error));return}
  const i=DB.exportaciones.findIndex(x=>x.id===data.id);if(i>=0)DB.exportaciones[i]=data;else DB.exportaciones.push(data);
  aviso("ZIP descargado y registrado en el historial");renderPanel();renderHistorial();renderCtx();
}

/* ---------- 5. Motor del exportador PLAME ----------
   Lógica del artefacto original. Los cálculos no se modificaron; solo se
   reemplazó dónde se guardan los datos (antes en el navegador, ahora en
   Supabase) y la descarga del ZIP. */
function startEngine(INIT){
/* Lista de clientes con su jornada semanal (archivo HORAS LABORALES). lv = lunes a viernes, sab = sábado; null = por definir. */
/* Las empresas vienen de la tabla «empresas» de Supabase (sección Empresas). */
const EMPRESAS=INIT.empresas;
/* base31: la planilla usa 31 días laborados todos los meses para el cálculo de sueldos; las horas y los días no laborados se calculan con el calendario real. */
/* Jornada por empresa. Si está por definir se usa 8.5 / 5.5 hasta que se indique. */
const jornadaDe=e=>{const lv=e.lv??8.5,sab=e.sab??5.5;const dias=(lv>0?5:0)+(sab>0?1:0);return {lv,sab,dom:0,prom:dias?Math.round((lv*5+sab)/dias*100)/100:8}};
const EMPRESA_CONFIG=new Proxy({},{get:(_,ruc)=>{const e=EMPRESAS.find(x=>x.ruc===ruc);return e?{jornada:jornadaDe(e)}:undefined}});
/* Reglas de columnas por empresa: la columna "h" se declara con "code" y reemplaza a la columna "replaces" cuando ambas existen. */
const REGLA_BRUTO_VAC=[
 {h:"SUELDO BRUTO",code:"0121",label:"Sueldo bruto como remuneración básica (regla de la empresa)",replaces:"SUELDO COMPUTABLE"},
 {h:"VACACIONES PAGADAS",code:"0118",label:"Vacaciones pagadas como remuneración vacacional (regla de la empresa)",replaces:"DESCANSO / REMUNERACION VACACIONAL"}
];
/* Se activa por empresa con la casilla «Regla sueldo bruto y vacaciones pagadas». */
/* Más los códigos PDT PLAME propios de la empresa que tienen una columna del Excel asociada (sección «Códigos PLAME»). */
const colMap=()=>{const e=empresa();if(!e)return [];const base=e.reglaBrutoVac?REGLA_BRUTO_VAC:[];const usadas=new Set(base.map(x=>x.h));
  const propios=(INIT.codigos||[]).filter(c=>c.ruc===e.ruc&&c.activo&&c.tipo==="concepto"&&c.columna_excel).map(c=>({h:norm(c.columna_excel),code:c.codigo,label:c.descripcion,propio:true}))
    .filter(x=>x.h&&!usadas.has(x.h)&&usadas.add(x.h));
  return base.concat(propios)};
/* Columnas asociadas a códigos propios de cualquier empresa: se leen siempre del Excel (sin quitarlas de las columnas adicionales). */
const columnasPropias=()=>[...new Set((INIT.codigos||[]).filter(c=>c.activo&&c.tipo==="concepto"&&c.columna_excel).map(c=>norm(c.columna_excel)).filter(Boolean))];
const ALL_COLMAP_H=REGLA_BRUTO_VAC.map(x=>x.h);
const BTK="20608947559";
const MESES=["ENERO","FEBRERO","MARZO","ABRIL","MAYO","JUNIO","JULIO","AGOSTO","SETIEMBRE","OCTUBRE","NOVIEMBRE","DICIEMBRE"];

/* ---------- Tabla 22 del PDT PLAME (SUNAT): 262 conceptos de ingresos, tributos y descuentos ----------
   Fuente: «Tabla informativa de ingresos, tributos y descuentos – PDT Planilla Electrónica PLAME».
   Se usa como catálogo de referencia, para sugerir códigos y para reconocer por su nombre las
   columnas nuevas de la planilla. */
const T22=[["0101","ALIMENTACIÓN PRINCIPAL EN DINERO"],["0102","ALIMENTACIÓN PRINCIPAL EN ESPECIE"],["0103","COMISIONES O DESTAJO"],["0104","COMISIONES EVENTUALES A TRABAJADORES"],["0105","TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 25%"],["0106","TRABAJO EN SOBRETIEMPO (HORAS EXTRAS) 35%"],["0107","TRABAJO EN DÍA FERIADO O DÍA DE DESCANSO"],["0108","INCREMENTO SNP 3.3 %"],["0109","INCREMENTO POR AFILIACIÓN A AFP 10.23%"],["0110","INCREMENTO POR AFILIACIÓN A AFP 3.00%"],["0111","PREMIOS POR VENTAS"],["0112","PRESTACIONES ALIMENTARIAS - SUMINISTROS DIRECTOS"],["0113","PRESTACIONES ALIMENTARIAS - SUMINISTROS INDIRECTOS"],["0114","VACACIONES TRUNCAS"],["0115","REMUNERACIÓN DÍA DE DESCANSO Y FERIADOS (INCLUIDA LA DEL 1° DE MAYO)"],["0116","REMUNERACIÓN EN ESPECIE"],["0117","COMPENSACIÓN VACACIONAL"],["0118","REMUNERACIÓN VACACIONAL"],["0119","REMUNERACIONES DEVENGADAS"],["0120","SUBVENCIÓN ECONÓMICA MENSUAL (SÓLO PRACTICANTE SENATI)"],["0121","REMUNERACIÓN O JORNAL BÁSICO"],["0122","REMUNERACIÓN PERMANENTE"],["0123","REMUNERACIÓN DE LOS SOCIOS DE COOPERATIVAS"],["0124","REMUNERACIÓN POR LA HORA DE PERMISO POR LACTANCIA"],["0125","REMUNERACIÓN INTEGRAL ANUAL – CUOTA"],["0126","INGRESOS DEL CONDUCTOR DE LA MICROEMPRESA – SIS"],["0127","INGRESOS DEL CONDUCTOR DE LA MICROEMPRESA – SEGURO REGULAR"],["0128","REMUNERACIÓN QUE EXCEDE EL VALOR DE MERCADO (DIVIDENDOS)"],["0201","ASIGNACIÓN FAMILIAR"],["0202","ASIGNACIÓN O BONIFICACIÓN POR EDUCACIÓN"],["0203","ASIGNACIÓN POR CUMPLEAÑOS"],["0204","ASIGNACIÓN POR MATRIMONIO"],["0205","ASIGNACIÓN POR NACIMIENTO DE HIJOS"],["0206","ASIGNACIÓN POR FALLECIMIENTO DE FAMILIARES"],["0207","ASIGNACIÓN POR OTROS MOTIVOS PERSONALES"],["0208","ASIGNACIÓN POR FESTIVIDAD"],["0209","ASIGNACIÓN PROVISIONAL POR DEMANDA DE TRABAJADOR DESPEDIDO"],["0210","ASIGNACIÓN VACACIONAL"],["0211","ASIGNACIÓN POR ESCOLARIDAD 30 JORNALES BÁSICOS/AÑO"],["0212","ASIGNACIONES OTORGADAS POR ÚNICA VEZ CON MOTIVO DE CIERTAS CONTINGENCIAS"],["0213","ASIGNACIONES OTORGADAS REGULARMENTE"],["0214","ASIGNACIÓN POR FALLECIMIENTO 1 UIT"],["0301","BONIFICACIÓN POR 25 Y 30 AÑOS DE SERVICIOS"],["0302","BONIFICACIÓN POR CIERRE DE PLIEGO"],["0303","BONIFICACIÓN POR PRODUCCIÓN, ALTURA, TURNO, ETC"],["0304","BONIFICACIÓN POR RIESGO DE CAJA"],["0305","BONIFICACIONES POR TIEMPO DE SERVICIOS"],["0306","BONIFICACIONES REGULARES"],["0307","BONIFICACIONES CAFAE"],["0308","COMPENSACIÓN POR TRABAJOS EN DÍAS DE DESCANSO Y EN FERIADOS"],["0309","BONIFICACIÓN POR TURNO NOCTURNO 20% JORNAL BÁSICO"],["0310","BONIFICACIÓN CONTACTO DIRECTO CON AGUA 20% JORNAL BÁSICO"],["0311","BONIFICACIÓN UNIFICADA DE CONSTRUCCIÓN"],["0312","BONIFICACIÓN EXTRAORDINARIA TEMPORAL – LEY 29351"],["0313","Bonificación Extraordinaria Temporal Proporcional – Ley 29351"],["0314","BONIFICACIÓN ESPECIAL POR TRABAJADOR AGRARIO LEY 31110 – BETA"],["0401","Gratificaciones de fiestas patrias y navidad"],["0402","Otras gratificaciones ordinarias"],["0403","Gratificaciones extraordinarias"],["0404","Aguinaldos de julio y diciembre"],["0405","Gratificaciones proporcionales"],["0406","Gratificaciones de Fiestas"],["0407","Gratificaciones proporcionales – Ley 29351"],["0408","Gratificaciones Fiestas Patrias y Navidad Trabajador Pesquero – Ley 30334"],["0409","Gratificaciones Proporcionales/Trunca Trabajador Pesquero – Ley 30334"],["0410","Gratificación Forma parte Remuner. Excede Valor de Mercado (Dividendo)"],["0501","Indemnización por despido injustificado u hostilidad"],["0502","Indemnización por muerte o incapacidad"],["0503","Indemnización por resolución de contrato sujeto a modalidad"],["0504","Indemnización por vacaciones no gozadas"],["0505","Indemnización por retención indebida de CTS"],["0506","Indemnización por no reincorporar a un trabajador cesado en un procedimiento de cese colectivo"],["0507","Indemnización por realizar horas extras impuestas por el empleador"],["0601","SISTEMA PRIVADO DE PENSIONES COMISIÓN (AFP) PORCENTUAL"],["0602","CONAFOVICER"],["0603","CONTRIBUCIÓN SOLIDARIA PARA LA ASISTENCIA PREVISIONAL"],["0604","ESSALUD \"+ VIDA SEGURO DE ACCIDENTES\""],["0605","RENTA QUINTA CATEGORÍA - RETENCIONES"],["0606","PRIMA DE SEGURO AFP"],["0607","SISTEMA NACIONAL DE PENSIONES – DL 19990"],["0608","SISTEMA PRIVADO DE PENSIONES - APORTACIÓN OBLIGATORIA"],["0609","SISTEMA PRIVADO DE PENSIONES - APORTACIÓN VOLUNTARIA"],["0610","ESSALUD SEGURO REGULAR PENSIONISTA"],["0611","OTROS APORTACIONES DEL TRABAJADOR/PENSIONISTA"],["0612","SISTEMA NACIONAL DE PENSIONES \"ASEGURA TU PENSIÓN\""],["0613","RÉGIMEN PENSIONARIO DECRETO LEY 20530"],["0614","RÉGIMEN DEL SERV.DIPLOMÁTICO DE LA REPÚB D.LEG 894"],["0615","RÉGIMEN DE PENSIONES MILITAR-POLICIAL"],["0616","APORTE MENSUAL AL FCJMMS – LEY 29741"],["0617","CUOTA FRACCIONAMIENTO – FONDO CJMMS – LEY 29741"],["0618","RENTA CUARTA CATEGORÍA RETENCIONES – CAS"],["0619","SNP TRABAJADOR INDEPENDIENTE – LEY 29903"],["0620","REP TRABAJADOR PESQUERO LEY 30003 – RETENCIÓN"],["0621","RENTA QUINTA CATEGORÍA REGULARIZACIÓN EJERCICIO ANTERIOR"],["0701","Adelanto"],["0702","Cuota sindical"],["0703","Descuento autorizado u ordenado por mandato judicial"],["0704","Tardanzas"],["0705","Inasistencias"],["0706","Otros descuentos no deducibles de la base imponible"],["0707","Otros descuentos deducibles de la base imponible"],["0801","SISTEMA PRIVADO DE PENSIONES - APORTACIÓN VOLUNTARIA"],["0802","FONDO DE DERECHOS SOCIALES DEL ARTISTA"],["0803","PÓLIZA DE SEGURO – D. LEG. N° 688"],["0804","ESSALUD (SEGURO REGULAR, CBSSP, AGRARIO/ ACUICULTOR Y CAS)"],["0805","Pensiones Seguro Complementario de Trabajo de Riesgo"],["0806","EsSalud Seguro Complementario de Trabajo de Riesgo"],["0807","SENATI"],["0808","IMPUESTO EXTRAORDINARIO DE SOLIDARIDAD"],["0809","OTRAS APORTACIONES DE CARGO DEL EMPLEADOR"],["0810","EPS SEGURO COMPLEMENTARIO DE TRABAJO DE RIESGO"],["0811","SEGURO INTEGRAL DE SALUD- SIS"],["0812","REP. TRABAJADOR PESQUERO LEY 30003 – EMPLEADOR"],["0813","ONP SEGURO COMPLEMENTARIO DE TRABAJO DE RIESGO"],["0814","COMPAÑÍA SEGURO – SEGURO COMPLEMENTARIO DE TRABAJO DE RIESGO"],["0815","ESSALUD + VIDA"],["0901","Bienes de la propia empresa otorgados para el consumo del trabajador"],["0902","Bono de productividad"],["0903","Canasta de navidad o similares"],["0904","Compensación por tiempo de servicios – CTS"],["0905","Gastos de representación (movilidad, vestuario, viáticos y similares) - libre disponibilidad"],["0906","Incentivo por cese del trabajador"],["0907","Licencia con goce de haber"],["0908","Movilidad de libre disposición"],["0909","Movilidad supeditada a asistencia y que cubre sólo el traslado"],["0910","Participación en las utilidades - pagadas antes de la declaración anual del impuesto a la renta"],["0911","Participación en las utilidades - pagadas después de la declaración anual del impuesto a la renta"],["0912","Pensiones de Jubilación o Cesantía, Montepío o Invalidez"],["0913","Recargo al consumo"],["0914","Refrigerio que no es alimentación principal"],["0915","Subsidios por maternidad"],["0916","Subsidios de incapacidad por enfermedad"],["0917","Condiciones de trabajo"],["0918","Impuesto a la renta de quinta categoría asumido"],["0919","SNP asumido"],["0920","SPP asumido"],["0921","Pensiones de Jubilación o Cesantía, Montepío o Invalidez Pendiente por Liquidar"],["0922","Sumas o bienes que no son de libre disposición"],["0923","Ingresos de cuarta categoría que son considerados de quinta categoría"],["0924","Ingresos cuarta-quinta sin relación de dependencia"],["0925","Ingreso del pescador y procesador artesanal independiente - Base de cálculo aporte EsSalud - Ley N° 27177"],["0926","Transferencia Directa al Expescador – Ley 30003"],["0927","Bonificación Prima Textil"],["0928","Devolución Retención Exceso de Imp. Renta 5ta. Categoría"],["0929","Otras Asig., Bonif. que forman parte Remun. y Excede Valor de Mercado (Dividendo)"],["0930","Remuneración que Excede el Valor de Mercado (Dividendo) de Periodos Anteriores"],["2001","Remuneración"],["2002","Salarios obreros"],["2003","Bonificación personal – Quinquenio"],["2004","Bonificación familiar"],["2005","Bonificación diferencial"],["2006","Aguinaldos"],["2007","Remuneración Vacacional"],["2008","Asignación por años de servicios"],["2009","Bonificación por escolaridad"],["2010","Compensación por tiempo de servicios"],["2011","Alimentación - CAFAE"],["2012","Movilidad – CAFAE"],["2013","Racionamiento – CAFAE"],["2014","Incentivos laborales – CAFAE"],["2015","Bono jurisdiccional/ bono fiscal"],["2016","Gastos operativos de magistrados y fiscales"],["2017","Asignación por servicio exterior"],["2018","Bonificación consular"],["2019","Asignación especial para docentes universitarios"],["2020","Homologación de docentes universitarios"],["2021","Asignación especial por labor pedagógica efectiva"],["2022","Asignación extraordinaria por trabajo asistencial"],["2023","Servicios extraordinarios PNP"],["2024","Asignaciones FFAA y PNP"],["2025","Combustible FFAA y PNP"],["2026","OTROS INGRESOS REMUNERATIVOS PERSONAL ADMINISTRATIVO"],["2027","OTROS INGRESOS NO REMUNERATIVOS PERSONAL ADMINISTRATIVO"],["2028","OTROS INGRESOS REMUNERATIVOS MAGISTRADOS"],["2029","OTROS INGRESOS NO REMUNERATIVOS MAGISTRADOS"],["2030","OTROS INGRESOS REMUNERATIVOS DOCENTES UNIVERSITARIOS"],["2031","OTROS INGRESOS NO REMUNERATIVOS DOCENTES UNIVERSITARIOS"],["2032","OTROS INGRESOS REMUNERATIVOS PROFESORADO"],["2033","OTROS INGRESOS NO REMUNERATIVOS PROFESORADO"],["2034","OTROS INGRESOS REMUNERATIVOS PROFESIONALES DE LA SALUD"],["2035","OTROS INGRESOS NO REMUNERATIVOS PROFESIONALES DE LA SALUD"],["2036","OTROS INGRESOS REMUNERATIVOS FFAA Y PNP"],["2037","OTROS INGRESOS NO REMUNERATIVOS FFAA Y PNP"],["2038","Asignación Especial – D.U. 126-2001"],["2039","Ingresos del D. Leg. 1057 – CAS"],["2040","REMUNERACIÓN POR DÍAS CON RELACIÓN LABORAL EN EL PERÍODO DEL CAS"],["2041","AGUINALDOS DE JULIO Y DICIEMBRE – LEY 29351"],["2042","BONIFICACIÓN ESPECIAL A SERV. PUB. DU 037-94"],["2043","REMUNERACIÓN VACACIONAL D.LEG 1057 – CAS"],["2044","AGUINALDO JULIO Y DICIEMBRE D.LEG 1057 – CAS"],["2045","LICENCIA CON GOCE DE HABER D.LEG 1057 – CAS"],["2046","VALORIZACIÓN PRINCIPAL - LEY 30057"],["2047","VALORIZACIÓN AJUSTADA - LEY 30057"],["2048","VALORIZACIÓN PRIORIZADA - LEY 30057"],["2049","ENTREGA ECONÓMICA POR VACACIONES - LEY 30057"],["2050","ENTREGA ECONÓMICA POR VACACIONES TRUNCAS - LEY 30057"],["2051","AGUINALDOS POR FIESTAS PATRIAS Y NAVIDAD- LEY 30057 Y LEY 30334"],["2052","AGUINALDOS TRUNCOS POR FIESTAS PATRIAS Y NAVIDAD- LEY 30057 Y LEY 30334"],["2053","AGUINALDOS PROPORCIONALES POR FIESTAS PATRIAS Y NAVIDAD- LEY 30057 Y LEY 30334"],["2054","INDEMNIZ POR DESTITUCIÓN NULA O INJUSTIFICADA - LEY 30057"],["2055","REMUNERACIÓN INTEGRAL MENSUAL - LEY 29944"],["2056","ASIGNACIÓN POR DIRECTOR DE UNIDAD DE GESTIÓN EDUCATIVA LOCAL - LEY 29944"],["2057","ASIGNACIÓN POR DIRECTOR DE GESTIÓN PEDAGÓGICA - LEY 29944"],["2058","ASIGNACIÓN POR ESPECIALISTA EN EDUCACIÓN - LEY 29944"],["2059","ASIGNACIÓN POR ESPECIALISTA EN INNOVACIÓN E INVESTIGACIÓN - LEY 29944"],["2060","ASIGNACIÓN POR DIRECTOR DE INSTITUCIÓN EDUCATIVA - LEY 29944"],["2061","ASIGNACIÓN POR SUB DIRECTOR DE INSTITUCIÓN EDUCATIVA - LEY 29944"],["2062","ASIGNACIÓN POR CARGOS JERÁRQUICOS DE INSTITUCIÓN EDUCATIVA - LEY 29944"],["2063","ASIGNACIÓN POR SERVICIO EN INSTITUCIÓN UNIDOCENTE, MULTIGRADO O BILINGÚE - LEY 29944"],["2064","ASIGNACIÓN POR TRABAJO EN ÁMBITO RURAL O DE FRONTERA - LEY 29944"],["2065","ASIGNACIÓN POR ASESORÍA. FORMACIÓN, CAPACITACIÓN Y/O ACOMPAÑAMIENTO - LEY 29944"],["2066","ASIGNACIÓN POR TIEMPO DE SERVICIOS - LEY 29944"],["2067","ASIGNACIÓN ESPECIAL A PROFESORES DEL VRAEM - Ley 29944"],["2068","INCENTIVO POR EXCELENCIA PROFESIONAL Y DESEMPEÑO DESTACADO - LEY 29944"],["2069","INCENTIVO POR ESTUDIOS DE POSTGRADO - LEY 29944"],["2070","ASIGNACIÓN DIFERENCIADA POR MAESTRÍA Y DOCTORADO - LEY 29944"],["2071","SUBSIDIO POR LUTO Y SEPELIO - LEY 29944"],["2072","COMPENSACIÓN EXTRAORDINARIA TRANSITORIA – LEY 29944"],["2073","DIFERENCIAL SUBSIDIO PAGAGO POR LA ENTIDAD PÚBLICA - D.LEG. 1057-CAS"],["2074","VALORIZACIÓN PRINCIPAL - DEC.LEGISL 1153"],["2075","BONIF POR PUESTO DE RESPONS JEFAT DE DPTO O SERVICIO -DL 1153"],["2076","BONIF POR PUESTO DE RESPONS JEFAT EN ESTABLEC DE SALUD I3, I4, MICRORREDES O REDES -DL 1153"],["2077","BONIF POR PUESTO ESPEC O DE DEDIC EXCLUS EN SERV DE SALUD PÚBLICA - DL 1153"],["2078","BONIF POR PUESTO ESPECIFICO - DL 1153"],["2079","BONIF POR PUESTO EN SERV DE SALUD PUBLICA-DL 1153"],["2080","DESCANSO VACACIONAL -- DL 1153"],["2081","DESCANSO VACACIONAL PROPORC -- DL 1153"],["2082","VAL PRIORIZ ZONA ALEJADA DE FRONTERA - DL 1153"],["2083","VAL PRIORIZ ZONA DE EMERGENCIA - DL 1153"],["2084","VAL PRIORIZ ATENCIÓN PRIMARIA DE SALUD - DL 1153"],["2085","VAL PRIORIZ ATENCIÓN ESPECIALIZADA - DL 1153"],["2086","VAL PRIORIZ ATENCIÓN EN SERV CRÍTICOS - DL 1153"],["2087","VAL PRIORIZ ATENCIÓN ESPEC DE SOPORTE - DL 1153"],["2088","SERVICIOS DE GUARDIA"],["2089","SERVV COMPLEMENTARIO EN SALUD - DL 1153"],["2090","ENTREGA ECON POR 25 AÑOS DE SERVICIO - DL 1153"],["2091","ENTREGA ECON POR 30 AÑOS DE SERVICIO - DL 1153"],["2092","ENTREGA ECON POR LUTO Y SEPELIO - DL 1153"],["2093","ASIGN POR CUMPLIM DE METAS INST, INDIC DESEMP - DL 1153"],["2094","GASTOS OPERATIVOS DE MAGISTRADOS Y FISCALES NO CONSTITUYE CONDICIÓN DE TRABAJO"],["2095","MONTO ÚNICO CONSOLIDADO (MUC) DU 038-2019"],["2096","ASIGNACIÓN POR CUMPLIR 25 AÑOS DE SERVICIOS"],["2097","ASIGNACIÓN POR CUMPLIR 30 AÑOS DE SERV"],["2098","ASIGNACIÓN POR LUTO Y SEPELIO DU 038-2019"],["2099","BET FIJO IMPONIBLE"],["2100","BET FIJO NO IMPONIBLE"],["2101","BET VARIABLE BONIFICACIÓN FAMILIAR"],["2102","BET VARIABLE BONIFICACIÓN DIFERENCIAL PERMANENTE"],["2103","BET VARIABLE BONIFICACIÓN DIFERENCIAL TEMPORAL"],["2104","BET VARIABLE CENTROS DE PRODUC Y SIMILARES"],["2105","BET VARIABLE OTROS DETERMIN POR LA DGGFRH"],["2106","COMPENSACIÓN POR VACACIONES TRUNCAS DU 38-2019"],["2107","SUBSIDIO POR GASTOS DE SEPELIO"],["2108","MUC Y BET AFECTO A CARGAS SOCIALES NOTIFICADO EN RESOLUCIÓN DIRECTORAL"],["2109","MUC Y BET NO AFECTO A CARGAS SOCIALES"],["2110","ASIGNACIÓN POR DESEMPEÑO EN PUESTOS DE GESTIÓN PEDAGÓGICA"],["2111","ASIG POR DESEMPEÑO EN PUESTO DE DIRECTOR GRAL (EESP)"],["2112","BONIF POR INSTIT EDUC UNIDOCENTE, MULTIGRADO O BILINGÜE"],["2113","BONIF. POR PRESTAR SERVICIO EN ÁMBITO RURAL O FRONTERA"],["2114","BONIFICACIÓN POR PALMAS MAGISTERIALES"],["2115","PREMIO ANUAL POR RESULTADOS DESTACADOS"],["2116","BONO DE INCENTIVO AL DESEMPEÑO ESCOLAR"]];
const T22_MAP=new Map(T22);
const GRUPOS_T22=[["01","Ingresos – remuneraciones"],["02","Ingresos – asignaciones"],["03","Ingresos – bonificaciones"],["04","Ingresos – gratificaciones y aguinaldos"],["05","Ingresos – indemnizaciones"],["06","Tributos y aportes del trabajador"],["07","Descuentos al trabajador"],["08","Aportes del empleador"],["09","Conceptos varios"],["20","Sector público"],["21","Sector público"]];
const grupoT22=c=>{const g=GRUPOS_T22.find(([p])=>String(c).startsWith(p));return g?g[1]:"Otros"};
/* Clasificador por nombre: compara las palabras del título de la columna con los nombres de la
   Tabla 22 (sector privado). Solo asigna un código cuando la coincidencia es clara y única. */
const STOP_T22=new Set("DE DEL LA LAS EL LOS Y O U A AL EN POR PARA CON SIN SU SUS QUE E N° NO ETC LEY DL".split(" "));
function tokensT22(s){return String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9Ñ ]/g," ").split(/\s+/)
  .filter(w=>w&&!STOP_T22.has(w)&&!/^\d+$/.test(w)).map(w=>{if(w.length>4)w=w.replace(/(ES|S)$/,"");if(w.length>5)w=w.replace(/[AO]$/,"");return w})}
const T22_TOK=T22.filter(([c])=>/^0[1-9]/.test(c)).map(([c,n])=>[c,n,new Set(tokensT22(n))]);
function porCatalogo(h){
  const H=[...new Set(tokensT22(h))];if(!H.length)return null;
  let best=null,empate=false;
  for(const [c,n,C] of T22_TOK){
    const m=H.filter(w=>C.has(w)).length;if(!m)continue;
    const ok=H.length===1?(C.size<=2&&H[0].length>=8&&T22_TOK.filter(x=>x[2].has(H[0])).length===1):((m===H.length||(m>=3&&m/H.length>=0.75))&&m/C.size>=0.5);
    if(!ok)continue;
    const sc=[m,-C.size];
    if(!best||sc[0]>best.sc[0]||(sc[0]===best.sc[0]&&sc[1]>best.sc[1])){best={c,n,sc};empate=false}
    else if(sc[0]===best.sc[0]&&sc[1]===best.sc[1]&&c!==best.c)empate=true;
  }
  return best&&!empate?{code:best.c,label:best.n}:null;
}

/* ---------- default settings ---------- */
const DEFAULT_CONCEPTS=[
 {h:"SUELDO COMPUTABLE",code:"0121",label:"Remuneración o jornal básico"},
 {h:"DESCANSO / REMUNERACION VACACIONAL",code:"0118",label:"Remuneración vacacional"},
 {h:"VENTA DE VACACIONES",code:"0117",label:"Compensación vacacional (verificar)"},
 {h:"LIQUIDACION VACACIONES TRUNCAS",code:"0114",label:"Vacaciones truncas"},
 {h:"ASIGNACION FAMILIAR",code:"0201",label:"Asignación familiar"},
 {h:"BONOS O COMISIONES",code:"",label:"Definir según el tipo de bono"},
 {h:"HORAS EXTRAS AL 25%",code:"0105",label:"Sobretiempo 25%"},
 {h:"HORAS EXTRAS AL 35%",code:"0106",label:"Sobretiempo 35%"},
 {h:"DESCUENTOS POR FALTAS U OTROS",code:"",label:"Definir (0704 tardanzas / 0705 inasistencias)"},
 {h:"RENTA 5TA CATEGORIA",code:"0605",label:"Renta de quinta categoría – retenciones"},
 {h:"PRESTAMOS / ADELANTOS",code:"0701",label:"Adelanto"},
 {h:"OTROS DESCUENTOS (CDG706)",code:"0706",label:"Otros descuentos no deducibles de la base"},
 {h:"RETENCIONES JUDICIALES",code:"0703",label:"Descuento por mandato judicial"},
 {h:"CTS",code:"0904",label:"Compensación por tiempo de servicios"},
 {h:"GRATIFICACION",code:"0406",label:"Gratificación FFPP y Navidad – Ley 29351"},
 {h:"BONIFICACION (9% O 6.75%)",code:"0312",label:"Bonificación extraordinaria – Ley 29351"},
 {h:"OTROS INGRESOS EXTRAORDINARIOS",code:"",label:"Definir según el caso"},
 {h:"REINTEGROS",code:"",label:"Definir según el concepto reintegrado"},
 {h:"MOVILIDADES",code:"0909",label:"Movilidad supeditada a asistencia"},
 {h:"SUBSIDIOS ESSALUD",code:"0916",label:"Subsidio por incapacidad (0915 si es maternidad)"},
 {h:"COMISION AFP (VARIABLE)",code:"0601",label:"SPP – comisión porcentual"},
 {h:"PRIMA DE SEGUROS (1.37%)",code:"0606",label:"SPP – prima de seguro"},
 {h:"APORTE OBLIGATORIO (10%)",code:"0608",label:"SPP – aportación obligatoria"},
 {h:"ONP",code:"0607",label:"Sistema Nacional de Pensiones D.L. 19990"},
 {h:"EPS",code:"",label:"Definir si hay descuento EPS u otros al trabajador (por ejemplo 0706)"},
 {h:"SIS",code:"0811",label:"Seguro Integral de Salud – SIS (empleador)"},
 {h:"ESSALUD",code:"0804",label:"EsSalud seguro regular – trabajador (empleador)"},
 {h:"EPS 2.25%",code:"0804",label:"EPS 2.25% · se suma a EsSalud (0804)"},
 {h:"VIDA LEY",code:"0803",label:"Póliza de seguro D. Leg. 688"}
];
const DEFAULT_SETTINGS={
  concepts:Object.fromEntries(DEFAULT_CONCEPTS.map(c=>[c.h,c.code])),
  snl:{vac:"23",faltas:"07",lic:"20",otros:"05"},
  jornada:{lv:8.5,sab:5.5,dom:0,prom:8},
  feriados:{"1":"1","4":"","5":"1","6":"7,29","7":"23,28,29","8":"6,30","10":"8","11":"1","12":"8,9,25"},
  pens4ta:"blank"
};
/* Lo guardado viene de Supabase (configuracion_empresa y ajustes_periodo); save() programa el guardado automático. */
function loadSaved(){return INIT.saved}
function save(){INIT.onSave(S)}
const saved=loadSaved();
const activas=()=>EMPRESAS.filter(e=>e.activa!==false);
function pickRuc(r){const a=activas();return a.some(e=>e.ruc===r)?r:(a.some(e=>e.ruc===BTK)?BTK:(a[0]?a[0].ruc:null))}
function migrate(obj){const o={};for(const k in (obj||{}))o[/-/.test(k)?k:`${BTK}-${k}`]=obj[k];return o}
const S={
  wb:null, sheets:[], month:null, year:new Date().getFullYear(), tab:"trab", open:{},
  ruc:pickRuc(saved.ruc),
  settingsBy:saved.settingsBy||(saved.settings?{[BTK]:saved.settings}:{}),
  over:migrate(saved.over), rh:migrate(saved.rh), settings:null
};
function useCompany(ruc){
  S.ruc=ruc;
  if(!S.settingsBy[ruc])S.settingsBy[ruc]=Object.assign(structuredClone(DEFAULT_SETTINGS),structuredClone(EMPRESA_CONFIG[ruc]||{}));
  S.settings=S.settingsBy[ruc];
  S.settings=Object.assign(structuredClone(DEFAULT_SETTINGS),S.settings);S.settingsBy[ruc]=S.settings;
  for(const c of DEFAULT_CONCEPTS) if(!(c.h in S.settings.concepts)) S.settings.concepts[c.h]=c.code;
  /* Versión 3: el EPS 2.25% del empleador se declara junto con EsSalud en el 0804 */
  if((S.settings.cv||0)<3){if(!S.settings.concepts["EPS 2.25%"])S.settings.concepts["EPS 2.25%"]="0804";S.settings.cv=3}
  if(!S.settings.jornadaManual&&EMPRESA_CONFIG[ruc])S.settings.jornada=structuredClone(EMPRESA_CONFIG[ruc].jornada);
}
if(S.ruc)useCompany(S.ruc);
const empresa=()=>EMPRESAS.find(e=>e.ruc===S.ruc);

/* ---------- helpers ---------- */
const RAIZ=INIT.root||document;const $=s=>RAIZ.querySelector(s)||(RAIZ!==document&&s==="#toast"?document.querySelector(s):null);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim();
const num=v=>{if(typeof v==="number")return isFinite(v)?v:0;const n=parseFloat(String(v??"").replace(/,/g,""));return isFinite(n)?n:0};
const r2=v=>Math.round((v+Number.EPSILON)*100)/100;
const f2=v=>r2(v).toFixed(2);
const fmt=v=>r2(v).toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});
const pad2=n=>String(n).padStart(2,"0");
const periodKey=()=>`${S.year}${pad2(S.month)}`;
const baseName=()=>`0601${periodKey()}${S.ruc}`;
const sk=()=>`${S.ruc}-${periodKey()}`;
function toast(msg){const t=$("#toast");t.textContent=msg;t.hidden=false;clearTimeout(toast._t);toast._t=setTimeout(()=>t.hidden=true,2600)}

function parseDate(v){
  if(v instanceof Date&&!isNaN(v)){const d=new Date(v.getTime()+12*3600e3);return {y:d.getFullYear(),m:d.getMonth()+1,d:d.getDate()}}
  if(typeof v==="number"&&v>20000&&v<80000){const d=XLSX.SSF.parse_date_code(v);return {y:d.y,m:d.m,d:d.d}}
  const s=String(v??"").trim();let m=s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if(m)return {y:+m[3],m:+m[2],d:+m[1]};
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return {y:+m[1],m:+m[2],d:+m[3]};
  return null;
}
const dstr=d=>d?`${pad2(d.d)}/${pad2(d.m)}/${d.y}`:"—";
const cmp=(a,b)=>(a.y-b.y)||(a.m-b.m)||(a.d-b.d);
const daysIn=(y,m)=>new Date(y,m,0).getDate();

function docInfo(raw){
  const s=String(raw??"").trim().replace(/\.0+$/,"");
  const digits=s.replace(/\D/g,"");
  if(!s)return null;
  if(typeof raw==="number")return digits.length<=8?{tipo:"01",num:digits.padStart(8,"0")}:{tipo:"04",num:digits};
  if(/^\d{8}$/.test(s))return {tipo:"01",num:s};
  if(/^\d{1,7}$/.test(s))return {tipo:"01",num:s.padStart(8,"0")};
  return {tipo:"04",num:s.toUpperCase()};
}
function rucFromDni(dni){
  const base="10"+String(dni).padStart(8,"0");const f=[5,4,3,2,7,6,5,4,3,2];
  let s=0;for(let i=0;i<10;i++)s+=(+base[i])*f[i];let r=11-(s%11);if(r===10)r=0;if(r===11)r=1;return base+r;
}
function rucOk(r){if(!/^\d{11}$/.test(r))return false;const f=[5,4,3,2,7,6,5,4,3,2];let s=0;for(let i=0;i<10;i++)s+=(+r[i])*f[i];let d=11-(s%11);if(d===10)d=0;if(d===11)d=1;return d===+r[10]}
function plain(s){return String(s??"").toUpperCase().replace(/Ñ/g,"\u0001").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\u0001/g,"Ñ").replace(/\|/g," ").replace(/\s+/g," ").trim()}
function cp1252(text){const out=new Uint8Array(text.length);for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);out[i]=c<256?c:63}return out}

/* ---------- workbook parsing ---------- */
const FIELDS={
  cod:["CODIGO","COD. TRABAJADOR","ITEM"],
  nombre:["NOMBRES Y APELLIDOS","APELLIDOS Y NOMBRES","APELLIDOS, NOMBRES","TRABAJADOR","COLABORADOR","NOMBRES","NOMBRE"],
  tipoDoc:["TIPO DE DOCUMENTO","TIPO DOC","TIPO DOC."],
  dni:["DNI","DNI / CE","DNI/CE","N° DOCUMENTO","NRO. DOCUMENTO","NRO DOCUMENTO","NUMERO DE DOCUMENTO","N° DE DOCUMENTO","DOC. IDENTIDAD","DOCUMENTO DE IDENTIDAD","DOCUMENTO"],
  alta:["FECHA DE ALTA SUNAT","FECHA DE ALTA","FECHA DE INGRESO","F. DE INGRESO","FECHA INGRESO","F. INGRESO","FEC. INGRESO","FECHA ALTA"],
  baja:["FECHA DE BAJA SUNAT","FECHA DE BAJA","FECHA DE CESE","F. DE SALIDA","FECHA DE SALIDA","FECHA CESE","F. CESE","FEC. CESE","FECHA BAJA","FECHA DE RENUNCIA","FECHA DE TERMINO DE CONTRATO","FECHA FIN DE CONTRATO","FECHA DE FIN DE CONTRATO"],
  modalidad:["MODALIDAD DE PAGO","MODALIDAD","TIPO DE PAGO"],tipoContrato:["TIPO DE CONTRATO","TIPO CONTRATO"],susp:["SUSPENSION DE 4TA"],
  pension:["AFP / ONP","AFP/ONP","SISTEMA PENSIONARIO","REGIMEN PENSIONARIO","AFP"],estatus:["ESTATUS","ESTADO"],
  sueldo:["SUELDO SEGUN CONTRATO","SUELDO BASICO","REMUNERACION BASICA","SUELDO PACTADO","SUELDO"],
  lab:["DIAS LABORADOS","DIAS TRABAJADOS","DIAS LAB"],faltas:["DIAS DE FALTAS CON DESCUENTO","DIAS DE FALTAS","FALTAS"],
  lic:["LICENCIAS / DESCANSO MEDICO","DESCANSO MEDICO","DIAS DE DESCANSO MEDICO","LICENCIAS"],
  vac:["DIAS DE VACACIONES GOZADAS","DIAS DE VACACIONES","VACACIONES GOZADAS"],
  vini:["INICIO DE VACACIONES","FECHA INICIO VACACIONES","FECHA DE INICIO DE VACACIONES","FECHA INICIO DE VACACIONES"],vfin:["FIN DE VACACIONES","FECHA FIN VACACIONES","FECHA DE FIN DE VACACIONES","FECHA FIN DE VACACIONES"],
  otros:["OTROS DIAS NO LABORADOS","DIAS NO LABORADOS"],
  rhMonto:["RECIBOS POR HONORARIOS","RH / RM","RH/RM"],rh4ta:["RENTA 4TA CATEGORIA"]
};
const isDocHdr=h=>/^(DNI|N° ?(DE )?DOCUMENTO|NRO\.? ?DOCUMENTO|NUMERO DE DOCUMENTO|DOC\. IDENTIDAD|DOCUMENTO( DE IDENTIDAD)?$)/.test(h);
const isNameHdr=h=>/NOMBRE|APELLIDO|TRABAJADOR|COLABORADOR/.test(h);
function cleanNote(t){t=String(t||"");const k=t.indexOf("Comentario:");if(t.includes("[Comentario encadenado]")&&k>=0)t=t.slice(k+11);return t.replace(/\r/g,"").replace(/[ \t]+/g," ").replace(/\n\s*\n+/g,"\n").trim()}
function noteDays(t,y,m){
  const out=new Set();if(!t)return out;
  const re=/(?<!\d)(\d{1,2})\s*[\/\-]\s*(\d{1,2})(?:\s*[\/\-]\s*(\d{4}|\d{2}))?(?!\d)/g;const toks=[];let x;
  while((x=re.exec(t))){let yy=x[3]?+x[3]:y;if(yy<100)yy+=2000;const dd=+x[1],mm=+x[2];if(mm>=1&&mm<=12&&dd>=1&&dd<=31)toks.push({y:yy,m:mm,d:dd,s:x.index,e:re.lastIndex})}
  for(let i=0;i<toks.length;i++){const a=toks[i],b=toks[i+1];
    if(b&&/^\s*(AL|A|HASTA)\s*$/i.test(t.slice(a.e,b.s))){const cur=new Date(a.y,a.m-1,a.d),end=new Date(b.y,b.m-1,b.d);let g=0;while(cur<=end&&g++<62){if(cur.getFullYear()===y&&cur.getMonth()+1===m)out.add(cur.getDate());cur.setDate(cur.getDate()+1)}i++}
    else if(a.y===y&&a.m===m)out.add(a.d)}
  return out}
function findCol(hdr,keys){
  for(const k of keys){const i=hdr.findIndex(h=>h===k);if(i>=0)return i}
  for(const k of keys){const i=hdr.findIndex(h=>h&&h.startsWith(k));if(i>=0)return i}
  return -1;
}
function modalidadPorContrato(v){const t=norm(v);if(/HONORARIO|RXH|\bR ?H\b|LOCACION/.test(t))return "Recibo por Honorarios";if(/ARRENDAMIENTO|ALQUILER/.test(t))return "Arrendamiento";if(/REGALIA/.test(t))return "Regalías";return "Planilla"}
function parseSheet(ws){
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  let hi=-1;
  for(let i=0;i<Math.min(aoa.length,40);i++){const r=(aoa[i]||[]).map(norm);if(r.some(isDocHdr)&&r.some(isNameHdr)){hi=i;break}}
  if(hi<0)return null;
  const hdrRaw=(aoa[hi]||[]).map(x=>String(x??"").replace(/\s+/g," ").trim());const hdr=hdrRaw.map(norm);const rg=XLSX.utils.decode_range(ws["!ref"]||"A1");
  const col={};for(const k in FIELDS)col[k]=findCol(hdr,FIELDS[k]);
  const ccol={};for(const c of DEFAULT_CONCEPTS)ccol[c.h]=findCol(hdr,[c.h]);
  for(const h of ALL_COLMAP_H){const j=hdr.findIndex(x=>x===h||(x&&x.startsWith(h)&&/^[\s\/(-]/.test(x.slice(h.length))&&!/PACTADO|CONTRATO|SEGUN/.test(x)));if(j>=0)ccol[h]=j}
  const extras=[];{const used=new Set(Object.values(ccol));
    let a=findCol(hdr,["SUELDO COMPUTABLE"]);
    if(a<0){const idx=[...Object.values(ccol).filter(x=>x>=0),...hdr.map((h,j)=>h&&AUTO_RULES.some(([re])=>re.test(h))?j:-1).filter(x=>x>=0)];a=idx.length?Math.min(...idx)-1:-1}
    let b=findCol(hdr,["COSTO EMPRESA","COSTO TOTAL","TOTAL COSTO"]);if(b<0)b=hdr.length;
    const hasComp=findCol(hdr,["SUELDO COMPUTABLE"])>=0;
    const fixed=new Set(Object.entries(col).filter(([k,x])=>x>=0&&!(k==="sueldo"&&!hasComp)).map(([,x])=>x));
    if(a>=-1&&b>a)for(let j=a+1;j<b;j++){if(fixed.has(j))continue;const h=hdr[j];if(!h||used.has(j)||/^(TOTAL|NETO|SUELDO NETO|COSTO|RECIBOS POR HONORARIOS|RENTA 4TA|DIAS|FECHA|CUENTA|BANCO|NRO|N° |CODIGO|PROVISION|% DE|SUELDO SEGUN|SUELDO PACTADO|EDAD|CARGO|PUESTO|AREA|CUSPP|CUPS|TELEFONO|HORAS (?!EXT))/.test(h)||/PACTADO|SEGUN CONTRATO|^DESCARGO|INGRESOS BRUTOS|^% /.test(h)||ccol[h]!==undefined)continue;ccol[h]=j;extras.push(h)}}
  for(const h of columnasPropias()){if(ccol[h]!==undefined)continue;const j=hdr.findIndex(x=>x===h);if(j>=0)ccol[h]=j}
  const rows=[];
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i]||[];const name=r[col.nombre],dni=r[col.dni];if(name&&/^TOTAL/.test(norm(name)))continue;if(dni!=null&&String(dni).replace(/[^0-9A-Z]/gi,"").length<6)continue;
    if(!name||dni==null||String(dni).trim()===""||/^-+$/.test(String(dni).trim()))continue;
    const g=k=>col[k]>=0?r[col[k]]:null;
    const amounts={};for(const h in ccol)if(ccol[h]>=0)amounts[h]=num(r[ccol[h]]);
    const notes=[],cm={};
    for(let j=0;j<Math.max(hdr.length,r.length);j++){const cell=ws[XLSX.utils.encode_cell({r:rg.s.r+i,c:rg.s.c+j})];
      if(cell&&cell.c&&cell.c.length){const t=cleanNote(cell.c.map(x=>x.t||"").join("\n"));if(!t)continue;notes.push({h:hdrRaw[j]||XLSX.utils.encode_col(rg.s.c+j),t});for(const k of ["vac","faltas","lic","alta","baja"])if(col[k]===j)cm[k]=t}}
    rows.push({row:i+1,cod:g("cod"),tipoDoc:norm(g("tipoDoc")),nombre:String(name).replace(/\s+/g," ").trim(),dniRaw:dni,modalidad:col.modalidad>=0?String(g("modalidad")??"").trim():modalidadPorContrato(g("tipoContrato")),
      susp:norm(g("susp")),pension:String(g("pension")??"").trim(),estatus:String(g("estatus")??"").trim(),sueldo:num(g("sueldo")),
      alta:parseDate(g("alta")),baja:parseDate(g("baja")),lab:num(g("lab")),faltas:num(g("faltas")),lic:num(g("lic")),vac:num(g("vac")),
      vini:parseDate(g("vini")),vfin:parseDate(g("vfin")),otros:num(g("otros")),hasOtros:col.otros>=0,hasLab:col.lab>=0,rhMonto:num(g("rhMonto")),rh4ta:num(g("rh4ta")),amounts,notes,cm});
  }
  return {rows,extras,missing:Object.keys(col).filter(k=>col[k]<0)};
}
function topText(ws,nr){try{if(!ws||!ws["!ref"])return "";const rg=XLSX.utils.decode_range(ws["!ref"]);rg.e.r=Math.min(rg.e.r,rg.s.r+(nr||6)-1);rg.e.c=Math.min(rg.e.c,rg.s.c+40);
  return XLSX.utils.sheet_to_json(ws,{header:1,defval:"",range:rg}).flat().join(" ")}catch(e){return ""}}
const ABR=["ENE","FEB","MAR","ABR","MAY","JUN","JUL","AGO","SET","OCT","NOV","DIC"];
function findPeriod(wb,fname){
  const votes={};const add=(m,y,w)=>{const k=`${y}-${pad2(m)}`;votes[k]=(votes[k]||0)+w};
  const scan=(t,w)=>{const nt=norm(t).replace(/SEPTIEMBRE/g,"SETIEMBRE");let m,found=false;
    const re=new RegExp("("+MESES.join("|")+")\\s*(?:DE\\s*|DEL\\s*|-|_)?\\s*(20\\d{2})","g");
    while((m=re.exec(nt))){add(MESES.indexOf(m[1])+1,+m[2],w);found=true}
    const re2=/\b[A-Z0-9]{2,12}-(\d{2})(\d{2})\b/g;
    while((m=re2.exec(nt))){if(+m[2]>=1&&+m[2]<=12&&+m[1]>=20&&+m[1]<=40){add(+m[2],2000+(+m[1]),w);found=true}}
    return found};
  const metaP=(wb.Workbook&&wb.Workbook.Sheets)||[];
  for(const n of wb.SheetNames){const m=metaP.find(x=>x.name===n);if(m&&m.Hidden)continue;scan(topText(wb.Sheets[n]),1)}
  const fn=norm(fname||"").replace(/SEPTIEMBRE/g,"SETIEMBRE").replace(/SEP\b/g,"SET");
  if(!scan(fname||"",5)){
    let mi=MESES.findIndex(x=>fn.includes(x));
    if(mi<0){const mA=fn.match(new RegExp("(^|[^A-Z])("+ABR.join("|")+")([^A-Z]|$)"));if(mA)mi=ABR.indexOf(mA[2])}
    if(mi>=0){const ym=fn.match(/\b(20\d{2})\b/);let y=ym?+ym[1]:null;
      if(!y){const best=Object.entries(votes).sort((a,b)=>b[1]-a[1])[0];y=best?+best[0].slice(0,4):new Date().getFullYear()}
      add(mi+1,y,5)}}
  const best=Object.entries(votes).sort((a,b)=>b[1]-a[1]);
  if(!best.length)return null;
  const [k,v]=best[0];return {y:+k.slice(0,4),m:+k.slice(5),votos:v,otros:best.slice(1).map(([k2])=>k2)};
}
function detectCompany(wb,fname){
  const key=e=>norm(e.nombre).replace(/[.,]/g," ").replace(/\b(S ?A ?C|SAC|E ?I ?R ?L|EIRL|S ?A)\b/g,"").replace(/\s+/g," ").trim();
  const clean=t=>norm(t).replace(/[.,]/g," ").replace(/\s+/g," ");
  const aliasCount={};for(const e of EMPRESAS)for(const a of String(e.alias||"").split("|"))if(a)aliasCount[norm(a)]=(aliasCount[norm(a)]||0)+1;
  const aliasHit=(e,t)=>{let w=0;for(const a0 of String(e.alias||"").split("|")){const al=norm(a0);if(al.length<3)continue;
    if(new RegExp("(^|[^A-Z0-9])"+al.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"([^A-Z0-9]|$)").test(t))w=Math.max(w,aliasCount[al]>1?0.4:1)}return w};
  const score=new Map();const add=(e,w)=>score.set(e,(score.get(e)||0)+w);
  const texts=[[fname||"",5]];
  const meta=(wb.Workbook&&wb.Workbook.Sheets)||[];const visible=n=>{const m=meta.find(x=>x.name===n);return !(m&&m.Hidden)};
  for(const n of wb.SheetNames.filter(n=>visible(n)&&!/^\d{1,2}\.\s*(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SET|SEP|OCT|NOV|DIC)/.test(norm(n))).slice(0,10))texts.push([topText(wb.Sheets[n],4),1]);
  let nuevo=null;
  for(const [t,w] of texts){const tc=clean(t);
    for(const e of EMPRESAS){
      if(tc.includes(e.ruc))add(e,3*w);
      const k=key(e),kc=k.replace(/ /g,""),tcc=tc.replace(/ /g,"");
      if(k.length>=4&&(tc.includes(k)||tcc.includes(kc)))add(e,2*w+k.length/100);
      else{const k2=k.replace(/^CONSORCIO\s+/,"");if(k2!==k&&k2.length>=5&&new RegExp("(^|[^A-Z0-9])"+k2.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"([^A-Z0-9]|$)").test(tc))add(e,2*w+k2.length/100)}
      const ah=aliasHit(e,tc)||aliasHit(e,tc.replace(/ /g,""));if(ah)add(e,ah*w);
    }
    const mr=tc.match(/RUC\W{0,4}(2\d{10})\b/);if(mr&&rucOk(mr[1])&&!EMPRESAS.some(e=>e.ruc===mr[1]))nuevo=nuevo||mr[1];
  }
  const best=[...score.entries()].sort((a,b)=>b[1]-a[1])[0];
  if(best)return best[0];
  if(nuevo){const e=INIT.onNewEmpresa(nuevo);$("#empresa").innerHTML="";return e}
  return null;
}
function renderEmpresa(){
  const sel=$("#empresa");
  if(!empresa()){sel.innerHTML="";$("#empNombre").textContent="Sin empresas activas";$("#empRuc").textContent="—";$("#empJornada").innerHTML="";if(INIT.onEmpresa)INIT.onEmpresa(null);return}
  if(!sel.options.length)sel.innerHTML=EMPRESAS.filter(e=>e.activa!==false||e.ruc===S.ruc).map(e=>`<option value="${e.ruc}">${esc(e.nombre)}${e.alias&&norm(e.alias.split("|")[0])!==norm(e.nombre).slice(0,e.alias.split("|")[0].length)?" ("+esc(e.alias.replace(/\|/g," / "))+")":""}</option>`).join("");
  sel.value=S.ruc;const e=empresa();$("#empNombre").textContent=e.nombre;$("#empRuc").textContent=S.ruc;
  const j=S.settings.jornada;$("#empJornada").innerHTML=`${e.alias?esc(e.alias.replace(/\|/g," / "))+" · ":""}L–V ${j.lv} h · sáb ${j.sab>0?j.sab+" h":"no trabajan"}`+(e.base31?' <span class="chip info">sueldos a 31 días</span>':"")+(e.porDefinir?' <span class="chip warn">jornada por definir</span>':"");
  if(INIT.onEmpresa)INIT.onEmpresa(e);
}
function loadWorkbook(buf,fname){
  let wb;
  try{wb=XLSX.read(buf,{type:"array",cellDates:true,cellStyles:true})}catch(e){toast("No se pudo leer el archivo. Verifica que sea un Excel (.xlsx).");return}
  const sheets=[];let rhSheet=null;const rhCands=[];const isRHName=nn=>/(RXH|R X H|HONORARIO|(^|[^A-Z])RH([^A-Z]|$)|4TA)/.test(nn);
  const per=findPeriod(wb,fname);
  const det=detectCompany(wb,fname);
  S.fileEmp=det||null;let sw="";
  const nCpe=INIT.onWorkbook?INIT.onWorkbook(wb,fname,det,per)||0:0;
  /* Hojas que nunca son planilla: registros de ventas/compras, resúmenes, validaciones… */
  const noPlanilla=n=>/VENTA|COMPRA|VALID|RESUMEN|FRACCION|FLUJO|DETRACC|CAJA|BANCO/.test(norm(n))||/REGISTRO DE (VENTAS|COMPRAS)|FORMATO (14|8)\.\d/.test(norm(topText(wb.Sheets[n],8)));
  if(det&&det.ruc!==S.ruc){useCompany(det.ruc);save();renderEmpresa();sw=`Archivo de ${det.nombre}: se cambió la empresa. `;toast(sw)}
  const meta=(wb.Workbook&&wb.Workbook.Sheets)||[];
  const usable=wb.SheetNames.filter(n=>{const m=meta.find(x=>x.name===n);if(m&&m.Hidden)return false;
    const base=n.replace(/\s*\(\d+\)\s*$/,"").trim();return !(base!==n.trim()&&wb.SheetNames.some(x=>x.trim()===base))});
  const fallbackM=per?per.m:(S.month||new Date().getMonth()+1);
  /* Construcción civil: hojas semanales o mensuales del régimen; se declaran junto con la planilla general */
  const ccHojas=[];for(const n of usable){if(isRHName(norm(n))||noPlanilla(n))continue;const p=parseConstruccion(wb.Sheets[n]);if(p)ccHojas.push({name:n.trim(),src:n,...p})}
  const esCCHoja=n=>ccHojas.some(h=>h.src===n);
  const tarWb=parseTareo(wb);
  /* Un archivo que solo trae el tareo (asistencias) se usa con la planilla de construcción civil cargada, o se guarda para la siguiente */
  if(!ccHojas.length&&tarWb.length&&!usable.some(n=>!noPlanilla(n)&&!isRHName(norm(n))&&parseSheet(wb.Sheets[n]))){
    const meses=tarWb.map(x=>MESES[x.mes-1].toLowerCase()).join(", ");
    if(S.cc){S.cc.tareo=tarWb;S.cc.tareoArchivo=fname;render();toast(`Tareo de ${meses} agregado a la planilla de construcción civil`)}
    else{S.tareoPend={tareo:tarWb,archivo:fname};toast(`Tareo de ${meses} guardado: ahora carga la liquidación con la planilla de construcción civil`)}
    return;
  }
  S.cc=ccHojas.length?{hojas:ccHojas,manual:null,tareo:tarWb.length?tarWb:(S.tareoPend?S.tareoPend.tareo:null),tareoArchivo:tarWb.length?null:(S.tareoPend?S.tareoPend.archivo:null),cols:[]}:null;
  for(const n of usable){
    const nn=norm(n);
    if(isRHName(nn)){rhCands.push(n);continue}
    if(noPlanilla(n)||esCCHoja(n))continue;
    let mi=MESES.findIndex(x=>nn.includes(x));if(mi<0&&nn.includes("SEPTIEMBRE"))mi=8;
    let mm=mi>=0?mi+1:0;const liq=!mm;
    if(!mm&&nn.includes("PLANILLA"))mm=fallbackM;
    if(!mm)continue;
    const p=parseSheet(wb.Sheets[n]);if(!p)continue;
    sheets.push({name:n.trim(),src:n,month:mm,liq,...p});
  }
  if(!sheets.length){for(const n of usable){if(isRHName(norm(n))||noPlanilla(n)||esCCHoja(n))continue;const p=parseSheet(wb.Sheets[n]);if(p&&p.rows.length){sheets.push({name:n.trim(),src:n,month:fallbackM,liq:true,...p});break}}}
  if(!sheets.length&&S.cc)sheets.push({name:"Construcción civil",src:null,month:fallbackM,liq:true,ccSolo:true,rows:[],extras:[],missing:[]});
  /* Sin hoja de planilla: si hay recibos por honorarios se generan igual el .ps4 y el .4ta */
  if(!sheets.length){
    if(!rhCands.length)for(const n of usable){if(noPlanilla(n))continue;if(/HONORARIO/.test(norm(topText(wb.Sheets[n]))))rhCands.push(n)}
    if(rhCands.some(n=>parseRHSheet(wb.Sheets[n])))sheets.push({name:"sin hoja de planilla",src:null,month:fallbackM,liq:true,sinPlanilla:true,rows:[],extras:[],missing:[]});
    else{
      toast(nCpe?`Esta liquidación no tiene planilla ni recibos por honorarios: sus ${nCpe} comprobante(s) están en «Validación de Ventas» y «Validación de Compras».`:"No encontré hojas de planilla ni de recibos por honorarios en este archivo (necesito una fila de títulos con DNI y nombres).");
      return;
    }
  }
  let yr=per?per.y:null;
  if(!yr)for(const n of wb.SheetNames.slice(0,4)){const a=topText(wb.Sheets[n]);const m=a.match(/\b(20\d{2})\b/);if(m){yr=+m[1];break}}
  S.rhFromFile=null;
  if(!rhCands.length)for(const n of wb.SheetNames){if(sheets.some(x=>x.name===n.trim()))continue;const t=norm(topText(wb.Sheets[n]));if(/HONORARIO/.test(t))rhCands.push(n)}
  for(const n of rhCands){if(parseRHSheet(wb.Sheets[n])){rhSheet=n;break}}
  S.liq=sheets.every(x=>x.liq);S.per=per;S.sheetName=sheets[0].name;
  if(rhSheet&&(S.liq||sheets.length===1)){const list=parseRHSheet(wb.Sheets[rhSheet]);if(list){S.rhFromFile={month:sheets[0].month,year:yr||S.year,list}}}
  S.extraCols=[...new Set(sheets.flatMap(s=>s.extras||[]))];
  S.sheets=sheets;S.wbRef=wb;S.year=yr||S.year;$("#year").value=S.year;
  if(S.rhFromFile){S.rh[`${S.ruc}-${S.rhFromFile.year}${pad2(S.rhFromFile.month)}`]=S.rhFromFile.list;save();toast(`${sw}${S.rhFromFile.list.length} recibo(s) leído(s) de la hoja de RxH`)}
  $("#planillaName").textContent=fname;
  const want=[10,9].find(m=>sheets.some(s=>s.month===m));
  S.month=S.month&&sheets.some(s=>s.month===S.month)?S.month:(want||sheets[0].month);
  render();
}

/* ---------- Construcción civil ----------
   Planillas del régimen de construcción civil (jornal básico, dominical, BUC, CONAFOVICER…), por semana o por mes.
   Las semanas del mes se suman por trabajador y se declaran junto con la planilla del régimen general, si la hay.
   El tareo (hoja de asistencias) da los días trabajados y, si trae horas de ingreso y salida, las horas. */
const CC_RULES=[
 [/^JORNAL (COMPUTABLE|BASICO)|^JORNALES?\b/,"0121","Remuneración o jornal básico"],
 [/^DOMINICAL|DESCANSO SEMANAL/,"0115","Remuneración día de descanso y feriados"],
 [/FERIADO.*LABORA|TRABAJO EN (DIA )?FERIADO/,"0107","Trabajo en día feriado o día de descanso"],
 [/^FERIADOS?\b/,"0115","Remuneración día de descanso y feriados"],
 [/^BUC\b|BONIFICACION UNIFICADA/,"0311","Bonificación unificada de construcción"],
 [/^VACACIONES/,"0114","Vacaciones truncas (10 % del jornal)"],
 [/HORAS? EXTRAS?.*100/,"0106","Sobretiempo (horas al 100 %)"],
 [/HORAS? EXTRAS?/,"0105","Sobretiempo (horas al 60 %)"],
 [/^BONIFICACION.*GRATIF|^BONIFICACION (9|6[.,]75)/,"0313","Bonificación extraordinaria proporcional – Ley 29351 y 30334"],
 [/^GRATIFICACION/,"0407","Gratificación proporcional – Ley 29351 y 30334"],
 [/ESCOLARIDAD/,"0211","Asignación por escolaridad (30 jornales al año)"],
 [/^BONIFICACION EXTRAORDINARIA$/,"0922","Sumas o bienes que no son de libre disposición"],
 [/MOVILIDAD/,"0909","Movilidad supeditada a asistencia"],
 [/\bCTS\b|TIEMPO DE SERVICIOS/,"0904","Compensación por tiempo de servicios"],
 [/CONAFOVICER/,"0602","CONAFOVICER"]
];
/* Redondeo a 2 decimales como Excel (227.715 → 227.72): evita el error de coma flotante al sumar semanas */
const rx=v=>Math.round(+((v||0)*100).toFixed(6))/100;
const esSemana=n=>/SEMANA|\bSEM\.?\s*\d|QUINCENA/.test(norm(n));
const mesEnNombre=n=>{const nn=norm(n).replace(/SEPTIEMBRE/g,"SETIEMBRE");const i=MESES.findIndex(x=>nn.includes(x));return i+1};
function parseConstruccion(ws){
  if(!ws||!ws["!ref"])return null;
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  let hi=-1;
  for(let i=0;i<Math.min(aoa.length,40);i++){const r=(aoa[i]||[]).map(norm);if(r.some(isDocHdr)&&r.some(isNameHdr)){hi=i;break}}
  if(hi<0)return null;
  const hdrRaw=(aoa[hi]||[]).map(x=>String(x??"").replace(/\s+/g," ").trim());const hdr=hdrRaw.map(norm);
  const tt=norm(topText(ws,hi+1));
  const tieneJornal=hdr.some(h=>/^JORNAL/.test(h));
  const esCC=(tieneJornal&&hdr.some(h=>/^BUC\b|BONIFICACION UNIFICADA|^DOMINICAL|CONAFOVICER/.test(h)))||(/CONSTRUCCION CIVIL/.test(tt)&&(tieneJornal||hdr.some(h=>/CONAFOVICER|^BUC\b/.test(h))));
  if(!esCC)return null;
  /* grupos de columnas (fila encima de los títulos, con celdas combinadas): DATOS LABORALES, INGRESOS, DESCUENTOS… */
  const rg=XLSX.utils.decode_range(ws["!ref"]);const grupo=[];
  if(hi>0){const g=aoa[hi-1]||[];
    for(let j=0;j<hdr.length;j++)grupo[j]=norm(g[j]);
    for(const m of ws["!merges"]||[])if(m.s.r===rg.s.r+hi-1){const t=norm(g[m.s.c-rg.s.c]);for(let c=m.s.c;c<=m.e.c;c++)grupo[c-rg.s.c]=t}}
  let gi=grupo.findIndex(t=>/^INGRESOS?\b/.test(t||""));
  if(gi<0)gi=hdr.findIndex(h=>/^JORNAL COMPUTABLE|^JORNAL SEMANAL|^JORNALES\b/.test(h));
  if(gi<0){const js=hdr.map((h,j)=>/^JORNAL/.test(h)?j:-1).filter(j=>j>=0);gi=js.length>1?js[1]:js[0]??-1}
  if(gi<0)return null;
  let fin=hdr.length;for(let j=gi+1;j<hdr.length;j++)if(/OTROS DATOS|ADICIONAL/.test(grupo[j]||"")||/FECHA DE NACIMIENTO|^DIRECCION/.test(hdr[j])){fin=j;break}
  /* columnas de días y horas (antes de los ingresos) */
  const antes=(re,no)=>hdr.map((h,j)=>j<gi&&re.test(h)&&!(no&&no.test(h))?j:-1).filter(j=>j>=0);
  const cDias=antes(/^DIAS (LABORADOS|TRABAJADOS|LAB)/,/DOMINGO|FERIADO/),cDom=antes(/DIAS.*DOMINGO/),cFer=antes(/^DIAS (DE )?FERIADOS?$/),cFerLab=antes(/FERIADO.*LABORA/),
    cDM=antes(/DESCANSO MEDICO|^DIAS (DE )?D\.? ?M\.?$/),cHE=antes(/^HORAS EXTRAS?/),cJornal=antes(/^JORNAL/);
  const cols=[],colIdx={};
  for(let j=gi;j<fin;j++){let h=hdr[j];if(!h||/^(SUB ?)?TOTAL|^NETO|REMUNERACION TOTAL|^TOTAL A PAGAR/.test(h))continue;if(colIdx[h]!=null){let k=2;while(colIdx[`${h} (${k})`]!=null)k++;h=`${h} (${k})`}colIdx[h]=j;cols.push(h)}
  const col={};for(const k of ["cod","nombre","dni","alta","baja","pension","estatus","tipoDoc"])col[k]=findCol(hdr,FIELDS[k]);
  col.modalidad=findCol(hdr,["MODO DE CONTRATACION","MODALIDAD DE PAGO","MODALIDAD","TIPO DE PAGO"]);
  let fecha=null;for(let i=0;i<hi&&!fecha;i++)for(const v of aoa[i]||[])if(v instanceof Date){fecha=parseDate(v);break}
  const suma=(r,cs)=>cs.reduce((s,j)=>s+num(r[j]),0);
  const rows=[];
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i]||[];const name=r[col.nombre],dni=r[col.dni];
    if(!name||/^TOTAL/.test(norm(name))||!/[A-Z]{2,}.*\s.*[A-Z]{2,}/i.test(String(name)))continue;
    if(dni==null||(typeof dni==="number"&&!Number.isInteger(dni)))continue;
    {const dg=String(dni).replace(/\D/g,"");if(dg.length<6||dg.length>15)continue}
    const g=k=>col[k]>=0?r[col[k]]:null;
    const amounts={};for(const h of cols)amounts[h]=num(r[colIdx[h]]);
    const cc={dias:suma(r,cDias),dom:suma(r,cDom),fer:suma(r,cFer),ferLab:suma(r,cFerLab),dm:suma(r,cDM),he:suma(r,cHE),jornal:cJornal.length?num(r[cJornal[0]]):0};
    rows.push({row:i+1,cod:g("cod"),tipoDoc:norm(g("tipoDoc")),nombre:String(name).replace(/\s+/g," ").trim(),dniRaw:dni,modalidad:col.modalidad>=0&&g("modalidad")?String(g("modalidad")).trim():"Planilla",
      susp:"",pension:String(g("pension")??"").trim(),estatus:String(g("estatus")??"").trim(),sueldo:cc.jornal*30,
      alta:parseDate(g("alta")),baja:parseDate(g("baja")),lab:cc.dias+cc.dom+cc.ferLab,faltas:0,lic:cc.dm,vac:0,vini:null,vfin:null,otros:0,hasOtros:false,hasLab:true,rhMonto:0,rh4ta:0,
      amounts,notes:[],cm:{},cc});
  }
  if(!rows.length)return null;
  return {cc:true,cols,rows,fecha,extras:[],missing:[]};
}
/* Semanas que se suman por defecto para el mes: las que no nombran otro mes y cuya fecha de cabecera es del periodo */
function ccSeleccionPorDefecto(y,m){
  const H=S.cc.hojas;const conSemana=H.some(h=>esSemana(h.name));
  let sel=H.filter(h=>{const mn=mesEnNombre(h.name);if(mn&&mn!==m)return false;if(h.fecha&&(h.fecha.m!==m||h.fecha.y!==y))return false;return !conSemana||esSemana(h.name)||mn===m});
  if(!sel.length)sel=H.filter(h=>{const mn=mesEnNombre(h.name);return !mn||mn===m});
  return sel.map(h=>h.name);
}
const ccSeleccion=()=>S.cc?(S.cc.manual||ccSeleccionPorDefecto(S.year,S.month)):[];
const claveDoc=v=>{const s=String(v??"").replace(/[^0-9A-Z]/gi,"").toUpperCase();return /^\d{1,8}$/.test(s)?s.padStart(8,"0"):s};
/* Suma por trabajador las semanas elegidas */
function ccFilas(){
  if(!S.cc)return [];
  const sel=new Set(ccSeleccion());const map=new Map();const cols=[];
  for(const h of S.cc.hojas){if(!sel.has(h.name))continue;
    for(const c of h.cols)if(!cols.includes(c))cols.push(c);
    for(const r of h.rows){const k=claveDoc(r.dniRaw);const a=map.get(k);
      if(!a){map.set(k,{...structuredClone(r),dniRaw:r.dniRaw,cc:{...r.cc,hojas:[h.name]}});continue}
      for(const c in r.amounts)a.amounts[c]=(a.amounts[c]||0)+r.amounts[c];
      for(const c of ["dias","dom","fer","ferLab","dm","he"])a.cc[c]+=r.cc[c];
      a.cc.hojas.push(h.name);a.lab+=r.lab;a.lic+=r.lic;
      if(r.alta&&(!a.alta||cmp(r.alta,a.alta)<0))a.alta=r.alta;
      if(r.baja&&(!a.baja||cmp(r.baja,a.baja)>0))a.baja=r.baja;
      if(r.pension)a.pension=r.pension;if(r.cc.jornal){a.cc.jornal=r.cc.jornal;a.sueldo=r.sueldo}}}
  S.cc.cols=cols;
  return [...map.values()];
}
/* ---------- Tareo (asistencias): hoja «RESUMEN <MES>» con una X por día trabajado y, si hay, horas de ingreso y salida ---------- */
/* Hora de una celda: se usa el texto que muestra Excel («07:30», «5:00 PM») para no depender de la zona horaria */
function horaCelda(ws,rg,i,j){
  const c=ws[XLSX.utils.encode_cell({r:rg.s.r+i,c:rg.s.c+j})];if(!c||c.v==null||c.v==="")return null;
  if(typeof c.v==="number"&&c.v>=0&&c.v<1)return Math.round(c.v*24*60)/60;
  const m=String(c.w??c.v).match(/^\s*(\d{1,2})[:.h](\d{2})(?::\d{2})?\s*([AP])?/i);if(!m)return null;
  let h=+m[1]+(+m[2])/60;if(m[3]&&/P/i.test(m[3])&&h<12)h+=12;if(m[3]&&/A/i.test(m[3])&&h>=12)h-=12;return h;
}
function parseTareo(wb){
  const out=[];
  for(const n of wb.SheetNames){
    const ws=wb.Sheets[n];if(!ws||!ws["!ref"])continue;
    const tt=norm(topText(ws,8));if(!/TAREO|ASISTENCIA/.test(tt+" "+norm(n)))continue;
    const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});const rg=XLSX.utils.decode_range(ws["!ref"]);
    let hi=-1;for(let i=0;i<Math.min(aoa.length,25);i++)if((aoa[i]||[]).some(v=>/^NOMBRES|APELLIDOS Y NOMBRES|TRABAJADOR/.test(norm(v)))){hi=i;break}
    if(hi<0)continue;
    const h0=(aoa[hi]||[]).map(norm);const cNom=h0.findIndex(v=>/^NOMBRES|APELLIDOS Y NOMBRES|TRABAJADOR/.test(v));
    let mes=mesEnNombre(n);if(!mes)for(const v of h0){const k=mesEnNombre(v||"");if(k){mes=k;break}}
    if(!mes)continue;
    const d=aoa[hi+1]||[];const cDia={};let esperado=1;
    for(let j=cNom+1;j<d.length;j++){const v=d[j];if(typeof v==="number"&&v===esperado){cDia[v]=j;esperado++}else if(esperado>1&&esperado<=31&&v!=null&&!(typeof v==="number"))break}
    if(Object.keys(cDia).length<28)continue;
    /* pares de horas: fila de fechas con «H. Ingreso / H. salida» debajo */
    const t=aoa[hi+2]||[];const pares=[];let anio=null;
    for(let j=0;j<d.length;j++)if(d[j] instanceof Date&&/INGRESO|ENTRADA/.test(norm(t[j]))){const f=parseDate(d[j]);if(f&&f.m===mes){pares.push({dia:f.d,ci:j,cf:j+1});anio=anio||f.y}}
    if(!anio){const m=(tt+" "+norm(n)).match(/\b(20\d{2})\b/);anio=m?+m[1]:null}
    const trab=[];
    for(let i=hi+1;i<aoa.length;i++){
      const r=aoa[i]||[];const nom=String(r[cNom]??"").replace(/\s+/g," ").trim();
      if(nom.length<5||!/[A-Z]{3}/i.test(nom)||/^(CARGOS?|PEON|OFICIAL|OPERARIO|LEYENDA|TOTAL)/.test(norm(nom)))continue;
      const dias=new Set();for(const k in cDia)if(/^X$/.test(norm(r[cDia[k]])))dias.add(+k);
      const horas=new Map();
      for(const p of pares){let a=horaCelda(ws,rg,i,p.ci),b=horaCelda(ws,rg,i,p.cf);if(a==null||b==null)continue;if(b<=a)b+=12;if(b<=a)b+=12;
        const bruto=b-a;horas.set(p.dia,Math.round((bruto-(bruto>=6?1:0))*100)/100);dias.add(p.dia)}
      if(!dias.size&&!horas.size)continue;
      trab.push({nombre:nom,dias,horas});
    }
    if(trab.length)out.push({hoja:n.trim(),mes,anio,trab});
  }
  return out;
}
const tokNombre=s=>plain(s).split(/\s+/).filter(w=>w.length>1);
function tareoDe(r){
  if(!S.cc||!S.cc.tareo)return null;
  const T=S.cc.tareo.find(t=>t.mes===S.month&&(!t.anio||t.anio===S.year));if(!T)return null;
  const a=new Set(tokNombre(r.nombre));let best=null,empate=false;
  for(const w of T.trab){const b=tokNombre(w.nombre);const c=b.filter(x=>a.has(x)).length;if(c<2||c<Math.min(a.size,b.length)*0.6)continue;
    if(!best||c>best.c){best={w,c};empate=false}else if(c===best.c)empate=true}
  return best&&!empate?best.w:null;
}
function tareoActual(){return S.cc&&S.cc.tareo?S.cc.tareo.find(t=>t.mes===S.month&&(!t.anio||t.anio===S.year))||null:null}

/* ---------- computation ---------- */
const AUTO_RULES=[
 [/SUMAS?\b.*BIENES?.*LIBRE DISP|BIENES?.*NO (SON )?(DE )?LIBRE DISP/,"0922","Sumas o bienes que no son de libre disposición"],
 [/MOVILIDAD.*LIBRE DISP/,"0908","Movilidad de libre disposición"],
 [/MOVILIDAD/,"0909","Movilidad supeditada a asistencia"],
 [/CONDICION(ES)? DE TRABAJO/,"0917","Condiciones de trabajo"],
 [/REFRIGERIO/,"0914","Refrigerio que no es alimentación principal"],
 [/CANASTA|NAVIDE/,"0903","Canasta de Navidad o similares"],
 [/INCENTIVO.*CESE/,"0906","Incentivo por cese del trabajador"],
 [/BONIFICACION(ES)? (DE |POR )?(PRODUCTIVIDAD|PRODUCCION)/,"0303","Bonificación por producción, altura, turno, etc."],
 [/BONO.*PRODUCTIVIDAD/,"0902","Bono de productividad"],
 [/UTILIDADES/,"0910","Participación en las utilidades"],
 [/VENTA DE VACACIONES|COMPENSACION VACACIONAL/,"0117","Compensación vacacional"],
 [/VACACIONES TRUNCAS/,"0114","Vacaciones truncas"],
 [/REMUNERACION VACACIONAL|DESCANSO VACACIONAL/,"0118","Remuneración vacacional"],
 [/ASIGNACION FAMILIAR/,"0201","Asignación familiar"],
 [/HORAS? EXT\w*.*25/,"0105","Sobretiempo 25%"],
 [/HORAS? EXT\w*.*35/,"0106","Sobretiempo 35%"],
 [/FERIADO/,"0107","Trabajo en día feriado o de descanso"],
 [/^(?!INTERESES).*\bCTS\b|TIEMPO DE SERVICIOS/,"0904","Compensación por tiempo de servicios"],
 [/GRATIFICACION/,"0406","Gratificación – Ley 29351"],
 [/BONIFICACION.*(9|EXTRAORDINARIA)/,"0312","Bonificación extraordinaria – Ley 29351"],
 [/SUBSIDIO.*MATERNIDAD/,"0915","Subsidio por maternidad"],
 [/SUBSIDIO/,"0916","Subsidio por incapacidad"],
 [/TARDANZA/,"0704","Tardanzas"],
 [/INASISTENCIA/,"0705","Inasistencias"],
 [/ADELANTO|PRESTAMO/,"0701","Adelanto"],
 [/CUOTA SINDICAL/,"0702","Cuota sindical"],
 [/JUDICIAL|RETENCION(ES)? (DE |POR )?ALIMENTOS|PENSION(ES)? (DE )?ALIMENTOS/,"0703","Descuento por mandato judicial"],
 [/^OTROS DESCUENTOS/,"0706","Otros descuentos no deducibles de la base imponible"],
 [/^EPS\b.*(2[.,]25|EMPLEADOR)|CREDITO EPS/,"0804","EPS 2.25% · se suma a EsSalud (0804)"],
 [/ESSALUD ?(\+|MAS) ?VIDA/,"0604","EsSalud + Vida"],
 [/VIDA LEY|SEGURO DE VIDA/,"0803","Póliza de seguro D. Leg. 688"],
 [/RENTA (DE )?5TA|QUINTA/,"0605","Renta de quinta categoría"],
 [/SUELDO COMPUTABLE|REMUNERACION BASICA|SUELDO BASICO|JORNAL BASICO|HABER BASICO|REMUNERACION COMPUTABLE/,"0121","Remuneración o jornal básico"],
 [/COMISION.*AFP|AFP.*COMISION/,"0601","SPP – comisión porcentual"],
 [/PRIMA.*SEGURO|SEGURO.*AFP/,"0606","SPP – prima de seguro"],
 [/APORTE OBLIGATORIO|AFP.*APORTE|APORTE.*AFP|FONDO DE PENSION/,"0608","SPP – aportación obligatoria"],
 [/\bONP\b|\bSNP\b|19990/,"0607","Sistema Nacional de Pensiones"],
 [/^SIS\b|SEGURO INTEGRAL/,"0811","Seguro Integral de Salud – SIS"],
 [/^ESSALUD\b|ESSALUD.*(9|REGULAR|APORTE)/,"0804","EsSalud seguro regular"],
 [/SENATI/,"0807","SENATI"],
 [/CONAFOVICER/,"0602","CONAFOVICER"],
 [/^BUC\b|BONIFICACION UNIFICADA DE CONSTRUCCION/,"0311","Bonificación unificada de construcción"],
 [/^DOMINICAL/,"0115","Remuneración día de descanso y feriados"],
 [/^COMISION(ES)?\b/,"0103","Comisiones o destajo"]
];
function codeInfo(h,cc){
  const cm=colMap().find(x=>x.h===h);if(cm)return {code:cm.code,src:cm.propio?"propio":"empresa",label:cm.label};
  const m=h.match(/(?:CDG|COD(?:IGO)?\.?)\s*(\d{3,4})\b/)||h.match(/\(\s*(\d{4})\s*\)/)||h.match(/^(0\d{3})\b|\s(0\d{3})$/);
  if(m){const c=(m[1]||m[2]).padStart(4,"0");return {code:c,src:"titulo"}}
  /* Construcción civil: códigos propios del régimen (BUC, dominical, CONAFOVICER…); se pueden cambiar en «Conceptos y jornada» */
  if(cc){const ov=S.settings.conceptsCC||{};
    if(h in ov){const code=ov[h]||"";const p=code&&(INIT.codigos||[]).find(c=>c.ruc===S.ruc&&c.activo&&c.tipo==="concepto"&&c.codigo===code);return p?{code,src:"config",label:p.descripcion+" (código propio)"}:{code,src:"config"}}
    for(const [re,c,l] of CC_RULES)if(re.test(h))return {code:c,src:"auto",label:l};
    for(const [re,c,l] of AUTO_RULES)if(re.test(h))return {code:c,src:"auto",label:l};
    const t=porCatalogo(h);if(t)return {code:t.code,src:"tabla22",label:t.label};
    return {code:"",src:""}}
  if(h in S.settings.concepts){const code=S.settings.concepts[h]||"";const p=code&&(INIT.codigos||[]).find(c=>c.ruc===S.ruc&&c.activo&&c.tipo==="concepto"&&c.codigo===code);return p?{code,src:"config",label:p.descripcion+" (código propio)"}:{code,src:"config"}}
  for(const [re,c,l] of AUTO_RULES)if(re.test(h))return {code:c,src:"auto",label:l};
  const t=porCatalogo(h);if(t)return {code:t.code,src:"tabla22",label:t.label};
  return {code:"",src:""};
}
const codeFor=(h,cc)=>codeInfo(h,cc).code;
function allConcepts(cc){if(cc)return ((S.cc&&S.cc.cols)||[]).map(h=>({h,code:"",label:"",cc:true}));const cm=colMap(),cmh=new Set(cm.map(x=>x.h));return DEFAULT_CONCEPTS.filter(c=>!cmh.has(c.h)).concat(cm.map(x=>({h:x.h,code:x.code,label:x.label,regla:!x.propio,propio:!!x.propio})),(S.extraCols||[]).filter(h=>!cmh.has(h)).map(h=>({h,code:"",label:"Columna adicional del Excel: revisa el código",extra:true})))}
/* Catálogo base (para todas las empresas) y descripción de un código según la empresa actual */
const SNL_BASE=[["05","Licencia sin goce de haber"],["07","Falta no justificada"],["20","Enfermedad o accidente (primeros 20 días)"],["21","Incapacidad temporal (subsidio)"],["23","Descanso vacacional"],["24","Cargo cívico / SMO"],["27","Licencia con goce de haber"]];
let _catalogo=null;
function catalogoBase(){if(_catalogo)return _catalogo;const m=new Map(T22);for(const c of DEFAULT_CONCEPTS)if(c.code&&!m.has(c.code))m.set(c.code,c.label);for(const [,c,l] of AUTO_RULES)if(!m.has(c))m.set(c,l);
  return _catalogo={concepto:[...m].sort((a,b)=>a[0].localeCompare(b[0])),snl:SNL_BASE.slice()}}
function descCodigo(tipo,code,h){const p=(INIT.codigos||[]).find(c=>c.ruc===S.ruc&&c.tipo===tipo&&c.codigo===code);if(p)return p.descripcion;const b=catalogoBase()[tipo].find(x=>x[0]===code);return b?b[1]:(h||"")}
const LIC_BASE=[["20","20 Enfermedad (primeros 20 días)"],["21","21 Incapacidad temporal (subsidio)"],["24","24 Cargo cívico / SMO"],["27","27 Licencia con goce"],["05","05 Licencia sin goce"]];
function licOpciones(){return LIC_BASE.concat((INIT.codigos||[]).filter(c=>c.ruc===S.ruc&&c.activo&&c.tipo==="snl"&&!LIC_BASE.some(b=>b[0]===c.codigo)).map(c=>[c.codigo,esc(`${c.codigo} ${c.descripcion} (propio)`)]))}
function feriadosDe(m){return String(S.settings.feriados[String(m)]||"").split(/[,;\s]+/).map(x=>+x).filter(x=>x>=1&&x<=31)}
function overFor(doc){const k=sk();S.over[k]=S.over[k]||{};S.over[k][doc]=S.over[k][doc]||{};return S.over[k][doc]}
function getOver(doc){return (S.over[sk()]||{})[doc]||{}}

function compute(){
  const sh=S.liq?(S.sheets.find(s=>s.name===S.sheetName)||S.sheets[0]):S.sheets.find(s=>s.month===S.month);if(!sh)return null;
  const y=S.year,m=S.month,D=daysIn(y,m),J=S.settings.jornada,fer=new Set(feriadosDe(m));
  const first={y,m,d:1},last={y,m,d:D};
  const workers=[],excluded=[],rhSrc=[];
  for(const r of sh.rows.concat(ccFilas())){
    const mod=norm(r.modalidad);
    if(mod==="PLANILLA"||/PLANILLA|BOLETA|5TA/.test(mod))workers.push(r);
    else if(mod.startsWith("RECIBO POR HONORARIOS"))rhSrc.push(r);
    else excluded.push(r);
  }
  const out=[];
  for(const r of workers){
    const di=docInfo(r.dniRaw);const td=r.tipoDoc||"";
    if(/^0?1$|^DNI/.test(td))di.tipo="01";else if(/^0?4$|CARNE|CE\b|EXTRANJ/.test(td))di.tipo="04";else if(/^0?7$|PASAPORTE/.test(td))di.tipo="07";else if(/^23$|PTP|CPP|PERMISO/.test(td))di.tipo="23";
    const o=getOver(di.num);
    const tipo=o.tipo||di.tipo;
    const alerts=[];
    let start=1,end=D;
    if(r.alta&&cmp(r.alta,last)>0)alerts.push({t:"bad",m:`Alta ${dstr(r.alta)} posterior al periodo`});
    if(r.alta&&r.alta.y===y&&r.alta.m===m)start=r.alta.d;
    if(r.baja&&cmp(r.baja,first)<0)alerts.push({t:"bad",m:`Baja ${dstr(r.baja)} anterior al periodo`});
    if(r.baja&&r.baja.y===y&&r.baja.m===m)end=r.baja.d;
    if(r.cc){out.push(computeCC(r,di,tipo,o,alerts,start,end,{y,m,D,J,fer,first,last}));continue}
    const fuera=(start-1)+(D-end);
    const vac=o.vac??r.vac, faltas=o.faltas??r.faltas, lic=o.lic??r.lic;
    const rOtros=r.hasOtros===false?fuera:r.otros;
    const rLab=r.hasLab===false?Math.max(0,D-fuera-r.faltas-r.vac-r.lic):r.lab;
    /* Base de días del Excel (30/31 o 31 fijo). Si la planilla cuenta el mes sobre 31 días y el trabajador
       ingresó o cesó en el mes, la diferencia con el calendario no es un día no laborado. */
    const sumX=rLab+r.faltas+r.vac+rOtros;
    const baseX=[sumX,sumX+r.lic].map(Math.round).find(v=>v===31||v===D)??null;
    const ajusteBase=fuera>0&&baseX&&baseX>D?baseX-D:0;
    const otrosSE=o.otros??Math.max(0,rOtros-fuera-ajusteBase);
    if(/CESAD|RETIRAD|^BAJA/.test(norm(r.estatus))&&!r.baja)alerts.push({t:"warn",m:"Figura como cesado pero no tiene fecha de cese: los días se cuentan hasta fin de mes"});
    if(rOtros<fuera&&o.otros==null)alerts.push({t:"warn",m:`Otros días (${rOtros}) menor a los días fuera de alta/baja (${fuera})`});
    if(otrosSE>0&&o.otros==null)alerts.push({t:"warn",m:`${otrosSE} día(s) no laborado(s) sin explicar por alta/baja → código ${S.settings.snl.otros}`});
    const suma=rLab+r.faltas+r.lic+r.vac+rOtros, sumaDM=rLab+r.faltas+r.vac+rOtros;
    const okSum=v=>Math.round(v)===D||(empresa().base31&&Math.round(v)===31);
    if(!okSum(suma)&&!okSum(sumaDM))alerts.push({t:"warn",m:`Los días del Excel suman ${sumaDM} (sin D.M.) o ${suma} (con D.M.) y el mes tiene ${D}${empresa().base31?" (o 31 por la base de sueldos)":""}`});
    // horas ordinarias
    let mins=0;
    const vi=r.vini&&r.vfin?r.vini:null,vf=r.vini&&r.vfin?r.vfin:null;
    const vacSet=noteDays(r.cm.vac,y,m),faltSet=noteDays(r.cm.faltas,y,m),licSet=noteDays(r.cm.lic,y,m);
    const vacCom=vacSet.size;
    if(vi)for(let d=1;d<=D;d++){const cur={y,m,d};if(cmp(cur,vi)>=0&&cmp(cur,vf)<=0)vacSet.add(d)}
    const usados=[];
    for(const [lbl,set,val,com] of [["vacaciones",vacSet,vac,vacCom],["faltas",faltSet,faltas,faltSet.size],["descanso/licencia",licSet,lic,licSet.size]]){
      if(set.size&&set.size!==val)alerts.push({t:"warn",m:`Las fechas de ${lbl} suman ${set.size} día(s) y la celda dice ${val}`});
      if(com)usados.push(lbl)}
    let vacD=0,faltD=0,licD=0;
    for(let d=start;d<=end;d++){
      if(vacSet.has(d)){vacD++;continue}
      if(faltSet.has(d)){faltD++;continue}
      if(licSet.has(d)){licD++;continue}
      if(fer.has(d))continue;
      const wd=new Date(y,m-1,d).getDay();
      mins+=Math.round((wd===0?J.dom:wd===6?J.sab:J.lv)*60);
    }
    if(usados.length)alerts.push({t:"info",m:`Fechas leídas del comentario: ${usados.join(", ")}`});
    if(vac>0&&!vacSet.size)alerts.push({t:"info",m:"Vacaciones sin fechas: se descuentan horas promedio"});
    if(lic>0&&r.cm.lic&&!/MEDIC/.test(norm(r.cm.lic))&&!o.licCode)alerts.push({t:"warn",m:`Licencia «${r.cm.lic.replace(/\s+/g," ").slice(0,60)}»: revisa el código (${S.settings.snl.lic})`});
    mins-=Math.round((Math.max(0,vac-vacD)+Math.max(0,faltas-faltD)+Math.max(0,lic-licD)+otrosSE)*J.prom*60);
    mins=Math.max(0,mins);
    let hOrdMin=o.hOrd!=null?Math.round(o.hOrd*60):mins;
    // sobretiempo
    let he25=0,he35=0;for(const h in r.amounts){const v=r.amounts[h];if(!v)continue;const c=codeFor(h);if(c==="0105")he25+=v;else if(c==="0106")he35+=v}
    let heEst=0;
    if((he25||he35)&&r.sueldo>0){const hh=r.sueldo/30/8;heEst=he25/(hh*1.25)+he35/(hh*1.35)}
    const heMin=o.he!=null?Math.round(o.he*60):Math.round(heEst*60);
    if((he25||he35)&&o.he==null)alerts.push({t:"warn",m:`Horas extras estimadas desde el monto (${(heEst).toFixed(2)} h): confirma con el registro`});
    // conceptos
    const lines=[];let ing=0,quinta=0;
    for(const c of allConcepts()){
      if(colMap().some(x=>x.replaces===c.h&&(x.h in r.amounts)))continue;
      const a=r2(r.amounts[c.h]||0);if(!a)continue;
      const code=codeFor(c.h);
      if(!code){alerts.push({t:"bad",m:`${c.h} S/ ${fmt(a)} sin código PLAME: no se exporta`});continue}
      lines.push({code,h:c.h,a});
      if(code==="0605")quinta+=a;else if(!/^0[678]/.test(code))ing+=a;
    }
    if(!lines.some(l=>!/^0[678]/.test(l.code)))alerts.push({t:"warn",m:"Sin ingresos en el mes"});
    if(o.hOrd!=null||o.he!=null||o.vac!=null||o.faltas!=null||o.lic!=null||o.otros!=null||o.licCode)alerts.push({t:"info",m:"Editado a mano"});
    const snl=[];
    if(vac>0)snl.push([S.settings.snl.vac,vac]);
    if(faltas>0)snl.push([S.settings.snl.faltas,faltas]);
    if(lic>0)snl.push([o.licCode||S.settings.snl.lic,lic]);
    if(otrosSE>0&&S.settings.snl.otros)snl.push([S.settings.snl.otros,otrosSE]);
    /* Días trabajados según las fechas de ingreso y cese (calendario real del mes) */
    const fueraPeriodo=(r.alta&&cmp(r.alta,last)>0)||(r.baja&&cmp(r.baja,first)<0);
    const diasPer=fueraPeriodo?0:Math.max(0,end-start+1);
    const diasTrab=Math.max(0,diasPer-vac-faltas-lic-otrosSE);
    out.push({r,tipo,doc:di.num,start,end,fuera,vac,faltas,lic,otrosSE,hOrdMin,heMin,lines,ing,quinta,snl,alerts,diasPer,diasTrab});
  }
  return {sheet:sh,D,workers:out,excluded,rhSrc};
}

/* Trabajador de construcción civil: días y horas del tareo o de la planilla semanal, sobretiempo de las columnas de horas extras */
function computeCC(r,di,tipo,o,alerts,start,end,P){
  const {y,m,D,J,fer,first,last}=P;
  const t=tareoDe(r),T=tareoActual();
  const diasPl=r.cc.dias+r.cc.dom+r.cc.ferLab;
  const enPeriodo=d=>d>=start&&d<=end;
  const diasT=t?[...t.dias].filter(enPeriodo).length:null;
  const dias=diasPl||diasT||0;
  const lic=o.lic??r.cc.dm;
  alerts.push({t:"info",m:`Construcción civil · ${r.cc.hojas.length} hoja(s): ${r.cc.hojas.join(", ")}`});
  if(t&&diasPl&&diasT!==diasPl)alerts.push({t:"warn",m:`El tareo marca ${diasT} día(s) y la planilla paga ${diasPl}: revisa las asistencias`});
  if(T&&!t)alerts.push({t:"warn",m:"No lo encontré en el tareo: las horas se calculan con los días de la planilla"});
  if(!dias&&!lic)alerts.push({t:"warn",m:"Sin días trabajados en las semanas elegidas"});
  /* horas ordinarias: por cada día del tareo, la jornada de ese día (o las horas de ingreso y salida, sin pasar la jornada);
     sin tareo, días de la planilla × horas promedio por día */
  let mins=0,extraT=0,fuente="";
  if(t&&diasT){
    for(const d of [...t.dias].filter(enPeriodo)){const wd=new Date(y,m-1,d).getDay();const jd=fer.has(d)?0:(wd===0?J.dom:wd===6?J.sab:J.lv);const h=t.horas.get(d);
      if(h!=null){mins+=Math.round(Math.min(h,jd)*60);extraT+=Math.max(0,h-jd)}else mins+=Math.round(jd*60)}
    fuente=`tareo «${T.hoja}»`;
  }else{mins=Math.round(dias*J.prom*60);fuente=`${dias} día(s) × ${J.prom} h`}
  const hOrdMin=o.hOrd!=null?Math.round(o.hOrd*60):mins;
  const heH=r.cc.he||r2(extraT);
  const heMin=o.he!=null?Math.round(o.he*60):Math.round(heH*60);
  if(!r.cc.he&&extraT>0&&o.he==null)alerts.push({t:"warn",m:`Horas extras según el tareo (${r2(extraT)} h): la planilla no trae horas extras`});
  /* Se suman por código antes de redondear (CTS 12 % + CTS 3 % → 0904), como en la boleta R08 */
  const porCodigo=new Map();let ing=0,quinta=0;
  for(const c of allConcepts(true)){
    const v=r.amounts[c.h]||0;if(!rx(v))continue;
    const code=codeFor(c.h,true);
    if(!code){alerts.push({t:"bad",m:`${c.h} S/ ${fmt(v)} sin código PLAME: no se exporta`});continue}
    const x=porCodigo.get(code)||{code,hs:[],v:0};x.hs.push(c.h);x.v+=v;porCodigo.set(code,x);
  }
  const lines=[...porCodigo.values()].map(x=>({code:x.code,h:x.hs.join(" + "),a:rx(x.v)})).filter(l=>l.a);
  for(const l of lines){if(l.code==="0605")quinta+=l.a;else if(!/^0[678]/.test(l.code))ing+=l.a}
  if(!lines.some(l=>!/^0[678]/.test(l.code)))alerts.push({t:"warn",m:"Sin ingresos en el mes"});
  if(o.hOrd!=null||o.he!=null||o.lic!=null||o.licCode)alerts.push({t:"info",m:"Editado a mano"});
  const snl=[];if(lic>0)snl.push([o.licCode||S.settings.snl.lic,lic]);
  const fueraPeriodo=(r.alta&&cmp(r.alta,last)>0)||(r.baja&&cmp(r.baja,first)<0);
  const diasPer=fueraPeriodo?0:Math.max(0,end-start+1);
  return {r,tipo,doc:di.num,start,end,fuera:0,vac:0,faltas:0,lic,otrosSE:0,hOrdMin,heMin,lines,ing,quinta,snl,alerts,diasPer,diasTrab:dias,cc:true,fuenteHoras:fuente,diasTareo:diasT};
}

/* ---------- recibos por honorarios ---------- */
function splitName(full){
  const w=plain(full).split(" ").filter(Boolean);
  if(w.length<3)return {ap:w[w.length-1]||"",am:"",no:w.slice(0,-1).join(" ")};
  return {ap:w[w.length-2],am:w[w.length-1],no:w.slice(0,-2).join(" ")};
}
function lastDay(){return `${S.year}-${pad2(S.month)}-${pad2(daysIn(S.year,S.month))}`}
function rhList(C){
  const k=sk();
  if(!S.rh[k]){
    S.rh[k]=C.rhSrc.filter(r=>r.rhMonto>0).map(r=>{const di=docInfo(r.dniRaw);const n=splitName(r.nombre);
      return {id:Math.random().toString(36).slice(2),tipo:"06",num:di.tipo==="01"?rucFromDni(di.num):di.num,ap:n.ap,am:n.am,no:n.no,serie:"E001",numero:"",
        monto:r2(r.rhMonto),fe:lastDay(),fp:lastDay(),ret:r.rh4ta>0?"1":"0",fuente:"Excel"}});
  }
  return S.rh[k];
}
function rhAlerts(x){
  const a=[];
  if(!x.numero)a.push("Falta número de recibo");
  if(x.tipo==="06"&&!rucOk(x.num))a.push("RUC inválido");
  if(!x.ap||!x.no)a.push("Falta apellido o nombre");
  if(!(num(x.monto)>0))a.push("Monto en cero");
  if(!x.fe)a.push("Faltan fechas: emisión");


  if(num(x.monto)>1500&&x.ret==="0")a.push("Monto > S/ 1,500 sin retención (¿tiene suspensión?)");
  return a;
}
function rhIn(x){
  const ini=`${S.year}-${pad2(S.month)}-01`,fin=lastDay();
  const ok=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||"");
  if(x.relleno)return {ok:false,m:"Fila con color de relleno: no se declara",c:x.relleno};
  if(!ok(x.fp))return {ok:false,m:"Sin fecha de pago válida: no se declara"};
  if(x.fp>fin)return {ok:false,m:"Pago posterior al periodo: no se declara"};
  const pIn=x.fp>=ini&&x.fp<=fin, eIn=ok(x.fe)&&x.fe>=ini&&x.fe<=fin;
  if(!pIn&&!eIn)return {ok:false,m:"Pago y emisión fuera del periodo: no se declara"};
  return {ok:true};
}
function parseRHSheet(ws){
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  let hi=-1;for(let i=0;i<Math.min(aoa.length,30);i++){const t=(aoa[i]||[]).map(norm).join("|");if(/EMISI/.test(t)&&/(RENTA BRUTA|MONTO|IMPORTE|TOTAL)/.test(t)){hi=i;break}}
  if(hi<0)return null;
  const rgR=XLSX.utils.decode_range(ws["!ref"]||"A1");const ncol=(aoa[hi]||[]).length;
  const fillOf=i=>{for(let j=0;j<ncol;j++){const c=ws[XLSX.utils.encode_cell({r:rgR.s.r+i,c:rgR.s.c+j})];const st=c&&c.s;
    if(!st||!st.patternType||st.patternType==="none")continue;const fg=st.fgColor||{};const rgb=String(fg.rgb||"").toUpperCase().slice(-6);
    if(rgb==="FFFFFF"||(fg.theme===0&&!fg.tint&&!rgb))continue;return rgb?"#"+rgb:"tema "+(fg.theme??"")}return ""};
  const h=aoa[hi].map(norm);const f=(...ks)=>{for(const k of ks){const i=h.findIndex(x=>x&&x.includes(k));if(i>=0)return i}return -1};
  const cFe=f("FECHA DE EMISION","FECHA EMISION","EMISION"),cFp=f("FECHA DE PAGO","FECHA PAGO"),cNro=f("NRO. DOC. EMITIDO","NRO DOC EMITIDO","N° DOC","COMPROBANTE"),
    cSerie=f("SERIE"),cNum=h.findIndex(x=>x==="NUMERO"||x==="NRO"),cEst=f("ESTADO"),cDocE=f("NRO. DOC. EMISOR","NRO DOC EMISOR","DOC. EMISOR","RUC"),cNom=f("APELLIDOS Y NOMBRES","RAZON SOCIAL","NOMBRE"),
    cBruto=f("RENTA BRUTA","MONTO TOTAL","IMPORTE","TOTAL"),cRet=f("IMPUESTO A LA RENTA","RETENCION","IMPUESTO"),cObs=f("OBSERVACION"),cDesc=f("DESCRIPCION");
  const iso=d=>d?`${d.y}-${pad2(d.m)}-${pad2(d.d)}`:"";
  const list=[];
  for(let i=hi+1;i<aoa.length;i++){
    const r=aoa[i]||[];const bruto=num(r[cBruto]);const doc=String(r[cDocE]??"").replace(/\D/g,"");
    if(!bruto||!doc)continue;
    if(cEst>=0){const e=norm(r[cEst]);if(/^(ANULADO|REVERTIDO)/.test(e))continue}
    let serie="",numero="";
    if(cSerie>=0&&cNum>=0&&cSerie!==cNum){serie=String(r[cSerie]??"").trim();numero=String(r[cNum]??"").trim()}
    else if(cNro>=0){const s=String(r[cNro]??"").trim();const m=s.match(/([A-Z0-9]{4})\s*-\s*(\d+)/i);if(m){serie=m[1].toUpperCase();numero=m[2]}}
    numero=numero.replace(/^0+(?=\d)/,"");
    const w=plain(r[cNom]).split(" ").filter(Boolean);
    const fe=parseDate(r[cFe]);let fp=null,fpTxt="";
    if(cFp>=0){const v=r[cFp];const strict=v instanceof Date||(typeof v==="number"&&v>20000&&v<80000)||/^\s*\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\s*$|^\s*\d{4}-\d{2}-\d{2}\s*$/.test(String(v??""));
      fp=strict?parseDate(v):null;if(!fp)fpTxt=String(v??"").trim()}
    const obs=[cObs>=0?String(r[cObs]??"").replace(/^[\s-]+|[\s-]+$/g,""):"",fpTxt].filter(Boolean).join(" · ");
    list.push({relleno:fillOf(i),id:Math.random().toString(36).slice(2),tipo:doc.length===11?"06":"01",num:doc,ap:w[0]||"",am:w[1]||"",no:w.slice(2).join(" "),
      serie:serie||"E001",numero,monto:r2(bruto),fe:iso(fe),fp:cFp>=0?iso(fp):(iso(fe)||lastDay()),ret:num(r[cRet])>0?"1":"0",fuente:"RxH",obs,
      desc:cDesc>=0?String(r[cDesc]??"").trim().slice(0,80):""});
  }
  return list.length?list:null;
}
function importRH(buf){
  let wb;try{wb=XLSX.read(buf,{type:"array",cellDates:true,cellStyles:true})}catch(e){toast("No se pudo leer el archivo de recibos.");return}
  let list=null;
  const order=[...wb.SheetNames].sort((a,b)=>(/(RXH|HONORARIO)/.test(norm(b))?1:0)-(/(RXH|HONORARIO)/.test(norm(a))?1:0));
  for(const n of order){list=parseRHSheet(wb.Sheets[n]);if(list)break}
  if(!list){toast("No reconocí recibos en ese archivo (busco la columna «Fecha de Emisión» y «Renta Bruta»).");return}
  S.rh[sk()]=list;save();render();toast(`${list.length} recibo(s) importado(s)`);
}

/* ---------- TXT builders ---------- */
const dmy=iso=>{const d=parseDate(iso);return d?dstr(d):""};
function build(C){
  const rem=[],jor=[],snl=[],ps4=[],q4=[];
  for(const w of C.workers){
    const agg={};for(const l of w.lines)agg[l.code]=r2((agg[l.code]||0)+l.a);
    if((agg["0606"]!=null||agg["0608"]!=null||/INTEGRA|PRIMA|PROFUTURO|HABITAT/i.test(w.r.pension))&&agg["0601"]==null)agg["0601"]=0;
    if(agg["0605"]==null)agg["0605"]=0;
    for(const code of Object.keys(agg).sort())rem.push(`${w.tipo}|${w.doc}|${code}|${f2(agg[code])}|${f2(agg[code])}|`);
    jor.push(`${w.tipo}|${w.doc}|${Math.floor(w.hOrdMin/60)}|${w.hOrdMin%60}|${Math.floor(w.heMin/60)}|${w.heMin%60}|`);
    for(const [c,d] of w.snl)snl.push(`${w.tipo}|${w.doc}|${c}|${d}|`);
  }
  const rh=rhList(C).filter(x=>rhIn(x).ok&&!rhAlerts(x).some(a=>/Falta número|Monto en cero|Faltan fechas/.test(a)));
  const seen=new Set();
  const tail=S.settings.pens4ta==="zero"?"0||":"||";
  for(const x of rh){
    const key=x.tipo+x.num;
    if(!seen.has(key)){seen.add(key);ps4.push(`${x.tipo}|${x.num}|${plain(x.ap)}|${plain(x.am)}|${plain(x.no)}|1|0|`)}
    q4.push(`${x.tipo}|${x.num}|R|${String(x.serie).toUpperCase()}|${x.numero}|${f2(num(x.monto))}|${dmy(x.fe)}|${dmy(x.fp<x.fe?x.fe:x.fp)}|${x.ret}|${tail}`);
  }
  return {rem,jor,snl,ps4,"4ta":q4};
}
const FILE_DESC={rem:"Ingresos, tributos y descuentos",jor:"Jornada laboral",snl:"Días subsidiados y no laborados",ps4:"Prestadores de servicios 4ta",
  "4ta":"Comprobantes de 4ta categoría"};

/* ---------- render ---------- */
function render(){
  const sinEmp=!empresa();$("#noEmpresas").hidden=!sinEmp;$("#exportWrap").hidden=sinEmp;if(sinEmp)return;
  // months
  const mb=$("#months");
  if(S.sheets.length){
    if(S.liq){
      mb.innerHTML=`<label class="f">Mes a declarar<select id="mesSel" style="min-width:9em">${MESES.map((m,i)=>`<option value="${i+1}"${i+1===S.month?" selected":""}>${m[0]+m.slice(1).toLowerCase()}</option>`).join("")}</select></label>`
        +(S.per?`<span class="note" style="align-self:flex-end">Leído del archivo: ${MESES[S.per.m-1].toLowerCase()} ${S.per.y}${S.per.otros.length?` · también aparece ${S.per.otros.map(k=>MESES[+k.slice(5)-1].toLowerCase()+" "+k.slice(0,4)).join(", ")}`:""}</span>`:`<span class="chip warn" style="align-self:flex-end">No encontré el mes en el archivo: elígelo</span>`)
        +(S.sheets.length>1?`<div class="row" style="width:100%">${S.sheets.map(x=>`<button type="button" data-sheet="${esc(x.name)}" aria-pressed="${x.name===S.sheetName}">${esc(x.name)}</button>`).join("")}</div>`:"");
    }else mb.innerHTML=S.sheets.map(s=>`<button type="button" data-m="${s.month}" aria-pressed="${s.month===S.month}">${esc(MESES[s.month-1].slice(0,3))}</button>`).join("");
    if(S.cc){const sel=ccSeleccion(),T=tareoActual();
      mb.insertAdjacentHTML("beforeend",`<div class="cc-bar" id="ccBar">
        <div><b>Construcción civil</b> · hojas que se suman en ${MESES[S.month-1].toLowerCase()} ${S.year}${S.cc.manual?' <button type="button" class="linkbtn" data-ccauto="1">volver a la selección automática</button>':""}</div>
        <div class="row" style="gap:4px 14px">${S.cc.hojas.map(h=>`<label class="check"><input type="checkbox" data-ccsheet="${esc(h.name)}"${sel.includes(h.name)?" checked":""}><span>${esc(h.name)} <span class="note">(${h.rows.length})</span></span></label>`).join("")}</div>
        <div class="row" style="gap:8px">${T?`<span class="chip ok">Tareo: ${esc(S.cc.tareoArchivo?S.cc.tareoArchivo+" · ":"")}${esc(T.hoja)} · ${T.trab.length} trabajador(es)</span>`:`<span class="chip ${S.cc.tareo&&S.cc.tareo.length?"warn":"muted"}">${S.cc.tareo&&S.cc.tareo.length?`El tareo cargado no es de ${MESES[S.month-1].toLowerCase()}`:"Sin tareo: horas = días de la planilla × "+S.settings.jornada.prom+" h"}</span>`}
          <label class="btn ghost sm" style="cursor:pointer">${T?"Cambiar tareo":"Cargar tareo (asistencias)"}<input type="file" id="fileTareo" accept=".xlsx,.xlsm,.xls" hidden></label></div>
      </div>`)}
  }
  const C=S.sheets.length?compute():null;
  $("#emptyState").hidden=!!C;$("#workspace").hidden=!C;$("#stats").hidden=!C;
  if(!C)return;
  $("#periodLabel").innerHTML=esc(`Periodo ${MESES[S.month-1]} ${S.year} · hoja «${C.sheet.name}» · ${C.D} días`)+(S.fileEmp&&S.fileEmp.ruc!==S.ruc?` <span class="chip bad">El archivo cargado es de ${esc(S.fileEmp.nombre)}</span>`:"");
  const files=build(C);
  const rh=rhList(C);
  const obsW=C.workers.filter(w=>w.alerts.some(a=>a.t!=="info")).length;
  const obsR=rh.filter(x=>rhIn(x).ok&&rhAlerts(x).length).length;
  $("#sWorkers").textContent=C.workers.length;
  $("#sIngresos").textContent=fmt(C.workers.reduce((s,w)=>s+w.ing,0));
  $("#sQuinta").textContent=fmt(C.workers.reduce((s,w)=>s+w.quinta,0));
  $("#sRH").textContent=rh.filter(x=>rhIn(x).ok).length;
  $("#sObs").textContent=obsW+obsR;
  $("#cTrab").textContent=C.workers.length;$("#cTrab").className="count"+(obsW?" warn":"");
  $("#cRH").textContent=rh.length;$("#cRH").className="count"+(obsR?" warn":"");
  RAIZ.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.tab===S.tab)));
  for(const t of ["trab","rh","arch","conf"])$("#v-"+t).hidden=S.tab!==t;
  if(S.tab==="trab")renderTrab(C);
  if(S.tab==="rh")renderRH(C,rh);
  if(S.tab==="arch")renderArch(C,files);
  if(S.tab==="conf")renderConf(C);
}
const GRUPOS=[["Desc. 07",/^07/],["5ta 0605",/^0605$/],["AFP 0601/06/08",/^060[168]$/],["ONP 0607",/^0607$/],["SIS 0811",/^0811$/],["EsSalud 0804",/^0804$/]];
const sumc=(w,re)=>w.lines.filter(l=>re.test(l.code)).reduce((s,l)=>s+l.a,0);
const chip=a=>`<span class="chip ${a.t==="bad"?"bad":a.t==="warn"?"warn":"info"}">${esc(a.m)}</span>`;
const hm=mins=>(mins/60).toFixed(2).replace(/\.00$/,"");

function renderTrab(C){
  const v=$("#v-trab");
  if(C.sheet.sinPlanilla){v.innerHTML=`<div class="alertbox info">Esta liquidación no tiene hoja de planilla: solo se leyeron los <b>recibos por honorarios</b>. Revisa la pestaña «Recibos por honorarios»; en «Archivos TXT» se generan el .ps4 y el .4ta.</div>`;return}
  const rows=C.workers.map((w,i)=>{
    const flag=w.alerts.some(a=>a.t!=="info");
    const open=S.open[w.doc];
    const main=`<tr class="${flag?"flag":""}">
      <td class="mono">${w.tipo}·${esc(w.doc)}</td>
      <td class="name" title="${esc(w.r.nombre)}">${w.r.notes.length?`<button class="linkbtn" data-toggle="${esc(w.doc)}" title="Ver comentarios del Excel">✎${w.r.notes.length}</button> `:""}${esc(w.r.nombre)}</td>
      <td class="mono" title="${esc(`Ingreso: ${dstr(w.r.alta)} · Cese: ${w.r.baja?dstr(w.r.baja):"sin fecha"}`)}">${w.r.alta&&w.r.alta.m===S.month&&w.r.alta.y===S.year?`<span class="chip info">ingreso ${pad2(w.r.alta.d)}/${pad2(w.r.alta.m)}</span>`:""}${w.r.baja&&w.r.baja.m===S.month&&w.r.baja.y===S.year?`<span class="chip warn">cese ${pad2(w.r.baja.d)}/${pad2(w.r.baja.m)}</span>`:""}${!(w.r.alta&&w.r.alta.m===S.month&&w.r.alta.y===S.year)&&!(w.r.baja&&w.r.baja.m===S.month&&w.r.baja.y===S.year)?(w.r.alta?`<span class="note">desde ${esc(dstr(w.r.alta))}</span>`:""):""}</td>
      <td class="num"${w.cc?` title="${esc(`Planilla: ${w.r.cc.dias} día(s) + ${w.r.cc.dom} domingo(s) + ${w.r.cc.ferLab} feriado(s) trabajados${w.diasTareo!=null?` · tareo: ${w.diasTareo} día(s)`:""} · horas: ${w.fuenteHoras}`)}"`:""}>${w.r.lab}${w.cc&&w.diasTareo!=null&&w.diasTareo!==w.r.lab?` <span class="chip warn">tareo ${w.diasTareo}</span>`:""}</td>
      <td class="num" title="${esc(`Del ${pad2(w.start)}/${pad2(S.month)} al ${pad2(w.end)}/${pad2(S.month)}: ${w.diasPer} día(s) en planilla − ${w.vac} vac. − ${w.faltas} faltas − ${w.lic} D.M./lic. − ${w.otrosSE} otros`)}"><b>${w.diasTrab}</b></td>
      <td class="num"><input type="number" min="0" max="31" data-ov="vac" data-doc="${esc(w.doc)}" value="${w.vac}" aria-label="Vacaciones"></td>
      <td class="num"><input type="number" min="0" max="31" data-ov="faltas" data-doc="${esc(w.doc)}" value="${w.faltas}" aria-label="Faltas"></td>
      <td class="num"><input type="number" min="0" max="31" data-ov="lic" data-doc="${esc(w.doc)}" value="${w.lic}" aria-label="Descanso médico"></td>
      <td class="num"><input type="number" min="0" max="31" data-ov="otros" data-doc="${esc(w.doc)}" value="${w.otrosSE}" aria-label="Otros no laborados"></td>
      <td class="num"><input type="number" min="0" step="0.5" data-ov="hOrd" data-doc="${esc(w.doc)}" value="${hm(w.hOrdMin)}" aria-label="Horas ordinarias"></td>
      <td class="num"><input type="number" min="0" step="0.5" data-ov="he" data-doc="${esc(w.doc)}" value="${hm(w.heMin)}" aria-label="Horas extras"></td>
      <td class="num">${fmt(w.ing)}</td>
      ${GRUPOS.map(([,re])=>{const v=sumc(w,re);return `<td class="num">${v?fmt(v):"—"}</td>`}).join("")}
      <td style="white-space:normal;min-width:180px">${w.alerts.length?w.alerts.map(chip).join(""):'<span class="chip ok">OK</span>'}</td>
      <td><button class="linkbtn" data-toggle="${esc(w.doc)}">${open?"Ocultar":"Detalle"}</button></td>
    </tr>`;
    const det=open?`<tr class="det"><td colspan="20"><div class="concepts">${w.lines.map(l=>`<span><b>${l.code}</b> ${esc(l.h.toLowerCase())} ${f2(l.a)}</span>`).join("")}${w.snl.map(([c,d])=>`<span><b>SNL ${c}</b> ${d} día(s)</span>`).join("")}${w.lic>0?`<label>Código licencia <select data-ovs="licCode" data-doc="${esc(w.doc)}"><option value="">${esc(S.settings.snl.lic)} (general)</option>${licOpciones().map(([c,l])=>`<option value="${c}"${getOver(w.doc).licCode===c?" selected":""}>${l}</option>`).join("")}</select></label>`:""}<span>Pensión: ${esc(w.r.pension||"—")}</span><span>Fila Excel ${w.r.row}</span>${Object.keys(getOver(w.doc)).length?`<button class="linkbtn" data-reset="${esc(w.doc)}">Volver a los valores del Excel</button>`:""}</div>${w.r.notes.length?`<div class="notes">${w.r.notes.map(n=>`<div><b>${esc(n.h)}:</b> ${esc(n.t)}</div>`).join("")}</div>`:""}</td></tr>`:"";
    return main+det;
  }).join("");
  const exc=C.excluded.length?`<p class="note">Fuera del PLAME (no son 4ta ni 5ta): ${C.excluded.map(r=>`${esc(r.nombre)} — ${esc(r.modalidad)} S/ ${fmt(r.rhMonto||r.sueldo)}`).join(" · ")}. Las regalías con retención de 2da categoría van en el PDT 617.</p>`:"";
  const ccN=C.workers.filter(w=>w.cc).length;
  const notaCC=ccN?`<div class="alertbox info"><b>Construcción civil: ${ccN} obrero(s)</b> de ${ccSeleccion().length} hoja(s) sumadas${C.workers.length>ccN?`, junto con ${C.workers.length-ccN} trabajador(es) del régimen general`:""}. Los días salen de la planilla (días laborados + domingos y feriados trabajados); las horas ordinarias, del tareo (jornada de cada día marcado: L–V ${S.settings.jornada.lv} h, sábado ${S.settings.jornada.sab} h) o, sin tareo, días × ${S.settings.jornada.prom} h; el sobretiempo, de las columnas de horas extras. Los códigos (jornal 0121, dominical 0115, BUC 0311, CONAFOVICER 0602…) se revisan en «Conceptos y jornada».</div>`:"";
  v.innerHTML=notaCC+`
  <p class="note">Las horas ordinarias se calculan con la jornada L–V ${S.settings.jornada.lv} h y sábado ${S.settings.jornada.sab} h, dentro de las fechas de alta y baja, sin los días de vacaciones y feriados. Faltas, descanso médico y otros días se restan a ${S.settings.jornada.prom} h por día. «Días trab.» cuenta los días del mes entre la fecha de ingreso y la de cese (calendario real), menos vacaciones, faltas, licencias y otros días no laborados; pasa el mouse para ver el detalle. Cualquier celda se puede corregir; el cambio se guarda automáticamente en la base de datos.</p>
  <div class="scroll"><table>
    <thead><tr><th>Doc.</th><th>Trabajador</th><th>Ingreso / cese</th><th class="num" title="Días laborados según el Excel">Días lab. Excel</th><th class="num" title="Días trabajados según las fechas de ingreso y cese">Días trab.</th><th class="num">Vac. ${esc(S.settings.snl.vac)}</th><th class="num">Faltas ${esc(S.settings.snl.faltas)}</th><th class="num">D.M. ${esc(S.settings.snl.lic)}</th><th class="num">Otros ${esc(S.settings.snl.otros)}</th><th class="num">H. ord.</th><th class="num">H. extra</th><th class="num">Ingresos</th>${GRUPOS.map(([n])=>`<th class="num">${n}</th>`).join("")}<th>Observaciones</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th colspan="11">Totales del periodo</th><th class="num">${fmt(C.workers.reduce((s,w)=>s+w.ing,0))}</th>${GRUPOS.map(([,re])=>`<th class="num">${fmt(C.workers.reduce((s,w)=>s+sumc(w,re),0))}</th>`).join("")}<th></th><th></th></tr></tfoot>
  </table></div>${exc}`;
}

function renderRH(C,rh){
  const v=$("#v-rh");
  const body=rh.map(x=>{const al=rhIn(x).ok?rhAlerts(x):[];return `<tr class="${al.length?"flag":""}">
    <td><select data-rh="tipo" data-id="${x.id}" aria-label="Tipo doc"><option value="06"${x.tipo==="06"?" selected":""}>06 RUC</option><option value="01"${x.tipo==="01"?" selected":""}>01 DNI</option><option value="04"${x.tipo==="04"?" selected":""}>04 CE</option></select></td>
    <td><input class="w" data-rh="num" data-id="${x.id}" value="${esc(x.num)}" aria-label="Número de documento"></td>
    <td><input class="w" data-rh="ap" data-id="${x.id}" value="${esc(x.ap)}" aria-label="Apellido paterno"></td>
    <td><input class="w" data-rh="am" data-id="${x.id}" value="${esc(x.am)}" aria-label="Apellido materno"></td>
    <td><input class="ww" data-rh="no" data-id="${x.id}" value="${esc(x.no)}" aria-label="Nombres"></td>
    <td><input data-rh="serie" data-id="${x.id}" value="${esc(x.serie)}" style="width:4.5em;text-align:left" aria-label="Serie"></td>
    <td><input data-rh="numero" data-id="${x.id}" value="${esc(x.numero)}" style="width:6em" aria-label="Número"></td>
    <td><input data-rh="monto" data-id="${x.id}" type="number" step="0.01" value="${esc(x.monto)}" style="width:7em" aria-label="Monto"></td>
    <td><input data-rh="fe" data-id="${x.id}" type="date" value="${esc(x.fe)}" style="width:auto" aria-label="Fecha de emisión"></td>
    <td><input data-rh="fp" data-id="${x.id}" type="date" value="${esc(x.fp)}" style="width:auto" aria-label="Fecha de pago"></td>
    <td><select data-rh="ret" data-id="${x.id}" aria-label="Retención"><option value="1"${x.ret==="1"?" selected":""}>Sí</option><option value="0"${x.ret==="0"?" selected":""}>No</option></select></td>
    <td class="num">${x.ret==="1"?fmt(num(x.monto)*.08):"—"}</td>
    <td style="white-space:normal;min-width:160px">${al.length?al.map(m=>`<span class="chip ${/Falta número|Monto en cero|Faltan fechas/.test(m)?"bad":"warn"}">${esc(m)}</span>`).join(""):'<span class="chip ok">OK</span>'}<span class="chip info">${esc(x.fuente)}</span>${(()=>{const q=rhIn(x);return q.ok?"":`<span class="chip warn">${q.c&&q.c[0]==="#"?`<span style="display:inline-block;width:.8em;height:.8em;border-radius:2px;vertical-align:-1px;margin-right:4px;border:1px solid var(--line);background:${esc(q.c)}"></span>`:""}${esc(q.m)}</span>`})()}${x.fe&&x.fp&&x.fp<x.fe?`<span class="chip info">Pago ${esc(dmy(x.fp))}: se declara ${esc(dmy(x.fe))}</span>`:""}${x.obs?`<span class="chip info">${esc(x.obs)}</span>`:""}</td>
    <td><button class="linkbtn" data-rhdel="${x.id}">Quitar</button></td></tr>`}).join("");
  const xl=C.rhSrc.filter(r=>r.rhMonto>0).map(r=>`${esc(r.nombre)} S/ ${fmt(r.rhMonto)}${r.rh4ta?` (ret. ${fmt(r.rh4ta)})`:""}${r.susp==="SI"?" · con suspensión":""}`).join(" · ");
  v.innerHTML=`
  <div class="row" style="justify-content:space-between">
    <p class="note" style="margin:0">Según el Excel, en ${MESES[S.month-1].toLowerCase()}: ${xl||"no hay recibos"}. Completa serie, número y fechas, o importa el reporte de recibos recibidos de SUNAT. Los recibos sin número no se exportan.</p>
    <div class="row">
      <label class="btn ghost sm" style="cursor:pointer">Importar reporte de recibos<input type="file" id="fileRH" accept=".xlsx,.xls,.csv" hidden></label>
      <button class="btn ghost sm" id="rhAdd">Agregar recibo</button>
      <button class="btn ghost sm" id="rhReset">Rehacer desde el Excel</button>
    </div>
  </div>
  <div class="scroll"><table>
    <thead><tr><th>Tipo</th><th>Documento</th><th>Ap. paterno</th><th>Ap. materno</th><th>Nombres</th><th>Serie</th><th>Número</th><th class="num">Monto</th><th>Emisión</th><th>Pago</th><th>Ret. 4ta</th><th class="num">8 %</th><th>Observaciones</th><th></th></tr></thead>
    <tbody>${body||`<tr><td colspan="14" class="note">No hay recibos para este periodo.</td></tr>`}</tbody>
  </table></div>`;
}

function renderArch(C,files){
  const v=$("#v-arch");
  const blockers=C.workers.flatMap(w=>w.alerts.filter(a=>a.t==="bad").map(a=>`${w.r.nombre}: ${a.m}`));
  const rhPend=rhList(C).filter(x=>!x.numero).length;
  v.innerHTML=`
  <div class="row" style="justify-content:space-between">
    <div><h2>${esc(baseName())}.*</h2><p class="note" style="margin:2px 0 0">Descomprime el ZIP en la carpeta de importación del PLAME (por defecto <span style="font-family:var(--mono)">C:\\Program Files (x86)\\SUNAT\\PDT PLAME\\...\\importa</span>) o selecciona cada archivo desde «Importar».</p></div>
    <button class="btn" id="dlZip">Descargar ZIP</button>
  </div>
  ${blockers.length||rhPend?`<div class="alertbox">${blockers.length?`<b>${blockers.length} observación(es) crítica(s):</b> ${esc(blockers.slice(0,4).join(" · "))}${blockers.length>4?" …":""}<br>`:""}${rhPend?`<b>${rhPend} recibo(s) sin número</b>: no van en .ps4 ni .4ta hasta completarlos.`:""}</div>`:""}
  ${(()=>{const miss={};for(const w of C.workers)for(const c of allConcepts(!!w.cc)){const a=r2(w.r.amounts[c.h]||0);if(a&&!codeFor(c.h,!!w.cc)){miss[c.h]=miss[c.h]||{t:0,n:0};miss[c.h].t+=a;miss[c.h].n++}}
    const k=Object.keys(miss);if(!k.length)return `<p class="note">Todas las columnas de la planilla con montos en este periodo tienen código PLAME y se exportan.</p>`;
    return `<div class="alertbox"><b>Columnas con montos sin código PLAME:</b> no se están exportando. Asigna el código y se agregan al .rem, o regístralo como <button class="linkbtn" data-ver-codigos="${S.ruc}">código propio de la empresa</button>.<div class="row" style="margin-top:8px">${k.map(h=>`<label class="f">${esc(h)} · ${miss[h].n} trab. · S/ ${fmt(miss[h].t)}<input list="dl-conceptos" data-cc="${esc(h)}" placeholder="código" style="width:6em"></label>`).join("")}</div></div>`})()}
  <div class="files">${Object.keys(files).map(ext=>`<article class="panel file">
    <header><div><div class="fn">${esc(baseName())}.${ext}</div><div class="desc">${FILE_DESC[ext]} · ${files[ext].length} línea(s)</div></div>
    <button class="btn ghost sm" data-copy="${ext}"${files[ext].length?"":" disabled"}>Copiar</button></header>
    ${files[ext].length?`<pre>${esc(files[ext].join("\n"))}</pre>`:`<pre class="empty">Sin registros para este periodo; no se incluye en el ZIP.</pre>`}
  </article>`).join("")}</div>
  <p class="note">Formato: campos separados por «|», montos con punto decimal y 2 decimales, fechas dd/mm/aaaa, texto en mayúsculas, codificación ANSI y fin de línea CRLF. Se envían todos los conceptos de la planilla: ingresos, descuentos, renta de 5ta, AFP (0601/0606/0608), ONP (0607), SIS (0811) y EsSalud (0804, que incluye el EPS 2.25% cuando la planilla lo trae). Las columnas nuevas se reconocen por su nombre con la Tabla 22; si un nombre no es claro, se avisa arriba para que elijas el código.</p>`;
  v._files=files;
}

function renderConf(C){
  const v=$("#v-conf");const st=S.settings;
  const present=new Set();for(const w of C.workers)for(const h in w.r.amounts)if(w.r.amounts[h])present.add(h);
  const hayCC=C.workers.some(w=>w.cc),hayGen=C.workers.some(w=>!w.cc)||!hayCC;
  const tablaCC=hayCC?`<section class="panel"><h3>Construcción civil: columnas → concepto PLAME</h3>
    <div class="scroll"><table><thead><tr><th>Columna</th><th>Código</th><th>Concepto</th></tr></thead><tbody>
    ${allConcepts(true).map(c=>{const ci=codeInfo(c.h,true);const tot=C.workers.filter(w=>w.cc).reduce((s,w)=>s+(w.r.amounts[c.h]||0),0);return `<tr><td>${esc(c.h)}${tot?` <span class="chip info">S/ ${fmt(tot)}</span>`:""}</td><td><input list="dl-conceptos" data-cc="${esc(c.h)}" data-ccmode="1" value="${esc(ci.code)}" style="width:4.5em;text-align:left" placeholder="—" aria-label="Código ${esc(c.h)}"${ci.src==="titulo"||ci.src==="empresa"||ci.src==="propio"?" disabled":""}>${ci.src==="auto"?' <span class="chip info">por nombre</span>':ci.src==="tabla22"?' <span class="chip info">Tabla 22</span>':""}</td><td style="white-space:normal">${esc(ci.label||(ci.code?descCodigo("concepto",ci.code):""))}</td></tr>`}).join("")}
    </tbody></table></div>
    <p class="note">Códigos según la boleta R08 de una planilla de construcción civil: jornal 0121, dominical 0115, BUC 0311, vacaciones 10 % 0114, horas extras 0105 / 0106, gratificación 0407, bonificación 9 % 0313, CTS 0904, movilidad 0909, bonificación extraordinaria 0922, CONAFOVICER 0602. Cámbialos si tu planilla los declara distinto.</p>
  </section>`:"";
  v.innerHTML=`<div class="grid2">
  <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${tablaCC}${hayGen?`<section class="panel"><h3>${hayCC?"Régimen general: c":"C"}olumnas del Excel → concepto PLAME (tabla 22)</h3>
    <div class="scroll"><table><thead><tr><th>Columna</th><th>Código</th><th>Concepto</th></tr></thead><tbody>
    ${allConcepts().map(c=>`<tr><td>${esc(c.h)}${c.extra?' <span class="chip warn">nueva</span>':""}${c.regla?' <span class="chip ok">regla de la empresa</span>':""}${c.propio?' <span class="chip ok">código propio de la empresa</span>':""}${(()=>{const x=colMap().find(y=>y.replaces===c.h);return x&&S.sheets.some(sh=>sh.rows.some(r=>x.h in r.amounts))?` <span class="chip info">reemplazada por ${esc(x.h)}</span>`:""})()}${present.has(c.h)?' <span class="chip info">con montos</span>':""}</td><td>${(()=>{const ci=codeInfo(c.h);return `<input list="dl-conceptos" data-cc="${esc(c.h)}" value="${esc(ci.code)}" style="width:4.5em;text-align:left" placeholder="—" aria-label="Código ${esc(c.h)}"${ci.src==="titulo"||ci.src==="empresa"||ci.src==="propio"?" disabled":""}>${ci.src==="titulo"?' <span class="chip ok">del título</span>':ci.src==="propio"?' <span class="chip ok">código propio</span>':ci.src==="auto"?' <span class="chip info">por nombre</span>':ci.src==="tabla22"?' <span class="chip info">Tabla 22</span>':""}`})()}</td><td style="white-space:normal">${esc(codeInfo(c.h).label||c.label)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="note">Una columna sin código no se exporta y aparece como observación. Para que un concepto no se envíe, deja su código vacío. Para registrar un código que no está en el catálogo o asociar una columna a un código propio de esta empresa, usa <button class="linkbtn" data-ver-codigos="${S.ruc}">Códigos PDT PLAME</button>.</p>
  </section>`:""}</div>
  <div style="display:flex;flex-direction:column;gap:14px">
  <section class="panel"><h3>Días no laborados (tabla 21)</h3>
    <div class="row">
      <label class="f">Vacaciones<input list="dl-snl" data-snl="vac" value="${esc(st.snl.vac)}" style="width:4em"></label>
      <label class="f">Faltas con descuento<input list="dl-snl" data-snl="faltas" value="${esc(st.snl.faltas)}" style="width:4em"></label>
      <label class="f">Licencia / descanso médico<input list="dl-snl" data-snl="lic" value="${esc(st.snl.lic)}" style="width:4em"></label>
      <label class="f">Otros días sin explicar<input list="dl-snl" data-snl="otros" value="${esc(st.snl.otros)}" style="width:4em"></label>
    </div>
    <p class="note">20 = enfermedad o accidente (primeros 20 días) · 23 = descanso vacacional · 07 = falta no justificada · 05 = licencia sin goce. Los días antes del alta o después de la baja no se declaran.</p>
  </section>
  <section class="panel"><h3>Jornada</h3>
    <div class="row">
      <label class="f">Lunes a viernes (h)<input type="number" step="0.5" data-j="lv" value="${st.jornada.lv}" style="width:5em"></label>
      <label class="f">Sábado (h)<input type="number" step="0.5" data-j="sab" value="${st.jornada.sab}" style="width:5em"></label>
      <label class="f">Domingo (h)<input type="number" step="0.5" data-j="dom" value="${st.jornada.dom}" style="width:5em"></label>
      <label class="f">Por día no laborado (h)<input type="number" step="0.5" data-j="prom" value="${st.jornada.prom}" style="width:5em"></label>
    </div>
    <label class="f">Feriados de ${MESES[S.month-1].toLowerCase()} (días del mes, separados por coma)<input type="text" data-fer="${S.month}" value="${esc(st.feriados[String(S.month)]||"")}" style="width:12em"></label>
    <p class="note">${(()=>{const j=S.settings.jornada,d=(j.lv>0?5:0)+(j.sab>0?1:0);return `${r2(j.lv*5+j.sab)} h semanales ÷ ${d} días = ${j.prom} h por día no laborado.`})()} Los feriados no se cuentan como horas trabajadas.${empresa().porDefinir?" <b>La jornada de esta empresa está por definir</b>: se usa 8.5 / 5.5 hasta que se confirme.":""}</p>
  </section>
  <section class="panel"><h3>Archivo .4ta</h3>
    <label class="f">Campos 10 y 11 (régimen pensionario del prestador)
      <select data-p4="1"><option value="blank"${st.pens4ta!=="zero"?" selected":""}>Vacíos  …|1|||</option><option value="zero"${st.pens4ta==="zero"?" selected":""}>Indicador 0  …|1|0||</option></select></label>
  </section>
  <button class="btn ghost sm" id="resetConf" style="align-self:flex-start">Restaurar valores por defecto</button>
  </div></div>`;
}

/* ---------- events ---------- */
async function readFile(f){return new Uint8Array(await f.arrayBuffer())}
$("#filePlanilla").addEventListener("change",async e=>{const f=e.target.files[0];if(f)loadWorkbook(await readFile(f),f.name)});
const dz=$("#dropPlanilla");
dz.addEventListener("dragover",e=>{e.preventDefault();dz.classList.add("over")});
dz.addEventListener("dragleave",()=>dz.classList.remove("over"));
dz.addEventListener("drop",async e=>{e.preventDefault();dz.classList.remove("over");const f=e.dataTransfer.files[0];if(f)loadWorkbook(await readFile(f),f.name)});
function setLiqPeriod(m,y){
  if(m)S.month=m;if(y)S.year=y;for(const x of S.sheets)x.month=S.month;if(S.cc)S.cc.manual=null;
  if(S.rhFromFile){S.rhFromFile.month=S.month;S.rhFromFile.year=S.year;S.rh[sk()]=structuredClone(S.rhFromFile.list);save()}
  S.open={};render();toast(`Periodo: ${MESES[S.month-1].toLowerCase()} ${S.year}`);
}
$("#months").addEventListener("click",e=>{const sb=e.target.closest("button[data-sheet]");if(sb){S.sheetName=sb.dataset.sheet;S.open={};render();return}
  const b=e.target.closest("button[data-m]");if(!b)return;S.month=+b.dataset.m;S.open={};render()});
$("#months").addEventListener("change",e=>{if(e.target.id==="mesSel")setLiqPeriod(+e.target.value,null)});
$("#year").addEventListener("change",e=>{const y=+e.target.value;if(!(y>2000))return;if(S.liq)setLiqPeriod(null,y);else{S.year=y;render()}});
RAIZ.querySelector(".tabs").addEventListener("click",e=>{const b=e.target.closest("button[data-tab]");if(!b)return;S.tab=b.dataset.tab;render()});

RAIZ.addEventListener("change",async e=>{
  const t=e.target;
  if(t.dataset.ovs){const o=overFor(t.dataset.doc);if(t.value)o[t.dataset.ovs]=t.value;else delete o[t.dataset.ovs];save();render();return}
  if(t.dataset.ov){const o=overFor(t.dataset.doc);const v=t.value===""?null:num(t.value);if(v==null)delete o[t.dataset.ov];else o[t.dataset.ov]=v;save();render();return}
  if(t.dataset.rh){const x=(S.rh[sk()]||[]).find(r=>r.id===t.dataset.id);if(x){x[t.dataset.rh]=t.dataset.rh==="monto"?r2(num(t.value)):t.value.trim();save();render()}return}
  if(t.id==="fileRH"){const f=t.files[0];if(f)importRH(await readFile(f));return}
  if(t.dataset.cc!=null){const v=t.value.replace(/\D/g,"").slice(0,4);if(t.dataset.ccmode){S.settings.conceptsCC=S.settings.conceptsCC||{};S.settings.conceptsCC[t.dataset.cc]=v}else S.settings.concepts[t.dataset.cc]=v;save();render();return}
  if(t.dataset.ccsheet!=null&&S.cc){S.cc.manual=[...RAIZ.querySelectorAll("[data-ccsheet]")].filter(x=>x.checked).map(x=>x.dataset.ccsheet);S.open={};render();return}
  if(t.id==="fileTareo"&&S.cc){const f=t.files[0];if(!f)return;let wb2;try{wb2=XLSX.read(await readFile(f),{type:"array",cellDates:true})}catch(err){toast("No se pudo leer el tareo");return}
    const tar=parseTareo(wb2);if(!tar.length){toast("No encontré una hoja de tareo con una X por día (por ejemplo «RESUMEN OCTUBRE»)");return}
    S.cc.tareo=tar;S.cc.tareoArchivo=f.name;const T=tareoActual();render();
    toast(T?`Tareo de ${MESES[T.mes-1].toLowerCase()}: ${T.trab.length} trabajador(es)`:`El tareo es de ${tar.map(x=>MESES[x.mes-1].toLowerCase()).join(", ")}: elige ese mes para usarlo`);return}
  if(t.dataset.snl){S.settings.snl[t.dataset.snl]=t.value.replace(/\D/g,"").slice(0,2);save();render();return}
  if(t.dataset.j){S.settings.jornadaManual=true;S.settings.jornada[t.dataset.j]=num(t.value);if(t.dataset.j!=="prom"){const j=S.settings.jornada,d=(j.lv>0?5:0)+(j.sab>0?1:0)+(j.dom>0?1:0);j.prom=d?r2((j.lv*5+j.sab+j.dom)/d):8}save();renderEmpresa();render();return}
  if(t.dataset.fer){S.settings.feriados[t.dataset.fer]=t.value;save();render();return}
  if(t.dataset.p4){S.settings.pens4ta=t.value;save();render();return}
});
RAIZ.addEventListener("click",async e=>{
  const t=e.target.closest("button");if(!t)return;
  if(t.dataset.toggle){S.open[t.dataset.toggle]=!S.open[t.dataset.toggle];render();return}
  if(t.dataset.ccauto&&S.cc){S.cc.manual=null;render();return}
  if(t.dataset.reset){const k=sk();if(S.over[k])delete S.over[k][t.dataset.reset];save();render();return}
  if(t.dataset.rhdel){const k=sk();S.rh[k]=(S.rh[k]||[]).filter(r=>r.id!==t.dataset.rhdel);save();render();return}
  if(t.id==="rhAdd"){const k=sk();(S.rh[k]=S.rh[k]||[]).push({id:Math.random().toString(36).slice(2),tipo:"06",num:"",ap:"",am:"",no:"",serie:"E001",numero:"",monto:0,fe:lastDay(),fp:lastDay(),ret:"1",fuente:"Manual"});save();render();return}
  if(t.id==="rhReset"){delete S.rh[sk()];save();render();toast("Recibos rehechos desde el Excel");return}
  if(t.id==="resetConf"){delete S.settingsBy[S.ruc];useCompany(S.ruc);save();render();toast("Valores por defecto restaurados");return}
  if(t.dataset.copy){const files=$("#v-arch")._files;const txt=files[t.dataset.copy].join("\r\n")+"\r\n";
    try{await navigator.clipboard.writeText(txt);toast("Copiado")}catch(err){const pre=t.closest(".file").querySelector("pre");const s=getSelection();const rg=document.createRange();rg.selectNodeContents(pre);s.removeAllRanges();s.addRange(rg);toast("Texto seleccionado: usa Ctrl+C")}return}
  if(t.id==="dlZip"){await downloadZip();return}
});

async function makeZip(){
  const files=$("#v-arch")._files;const zip=new JSZip();let n=0;
  for(const ext in files){if(!files[ext].length)continue;zip.file(`${baseName()}.${ext}`,cp1252(files[ext].join("\r\n")+"\r\n"));n++}
  if(!n)return null;
  return zip.generateAsync({type:"blob",compression:"DEFLATE"});
}
function resumen(){
  const C=compute();if(!C)return null;const rh=rhList(C);
  return {ruc:S.ruc,empresa:empresa().nombre,periodo:periodKey(),trabajadores:C.workers.length,
    ingresos:r2(C.workers.reduce((s,w)=>s+w.ing,0)),quinta:r2(C.workers.reduce((s,w)=>s+w.quinta,0)),
    recibos:rh.filter(x=>rhIn(x).ok).length,
    observaciones:C.workers.filter(w=>w.alerts.some(a=>a.t!=="info")).length+rh.filter(x=>rhIn(x).ok&&rhAlerts(x).length).length,
    codigos:codigosUsados(C)};
}
/* Códigos que lleva la exportación (se guardan en el historial para protegerlo) */
function codigosUsados(C){
  const m=new Map();
  for(const w of C.workers){for(const l of w.lines)if(!m.has("c"+l.code))m.set("c"+l.code,{tipo:"concepto",codigo:l.code,descripcion:descCodigo("concepto",l.code,l.h)});
    for(const [c] of w.snl)if(!m.has("s"+c))m.set("s"+c,{tipo:"snl",codigo:c,descripcion:descCodigo("snl",c)})}
  return [...m.values()].sort((a,b)=>a.tipo.localeCompare(b.tipo)||a.codigo.localeCompare(b.codigo));
}
async function downloadZip(){
  const blob=await makeZip();if(!blob){toast("No hay registros para exportar");return}
  const fname=`PLAME_${empresa().nombre.replace(/[^A-Z0-9]+/gi,"_").replace(/^_|_$/g,"")}_${periodKey()}.zip`;
  try{const u=URL.createObjectURL(blob);const a=document.createElement("a");a.href=u;a.download=fname;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000)}
  catch(err){toast("No se pudo descargar: usa «Copiar» en cada archivo");return}
  const r=resumen();if(r){r.archivo=fname;INIT.onExport(r)}else toast("ZIP descargado");
}
$("#empresa").addEventListener("change",e=>{useCompany(e.target.value);save();renderEmpresa();S.open={};render();toast(`Empresa: ${empresa().nombre}`)});
$("#year").value=S.year;
renderEmpresa();
render();
return {
  /* Después de crear, editar o eliminar empresas */
  empresasCambiaron(){
    $("#empresa").innerHTML="";
    const r=pickRuc(S.ruc);
    if(r)useCompany(r);else{S.ruc=null;S.settings=null}
    renderEmpresa();S.open={};render();
  },
  /* Abrir el exportador con una empresa elegida desde el panel */
  abrirEmpresa(ruc){
    if(!EMPRESAS.some(e=>e.ruc===ruc))return;
    if(ruc!==S.ruc){useCompany(ruc);save();S.open={}}
    $("#empresa").innerHTML="";renderEmpresa();render();
  },
  /* Códigos propios agregados, editados o eliminados: se vuelve a leer el Excel ya cargado */
  codigosCambiaron(){
    if(S.wbRef&&S.sheets.length){for(const sh of S.sheets){const ws=S.wbRef.Sheets[sh.src];if(!ws)continue;const p=parseSheet(ws);if(p)Object.assign(sh,p)}S.extraCols=[...new Set(S.sheets.flatMap(x=>x.extras||[]))]}
    renderEmpresa();render();
  },
  catalogoBase,
  grupoT22,
  /* Resumen de observaciones de la liquidación cargada (para las recomendaciones) */
  observaciones(){
    if(!S.sheets.length||!S.ruc)return null;
    const C=compute();if(!C)return null;
    const rh=rhList(C);const ok=rh.filter(x=>rhIn(x).ok);
    const sinCod={};for(const w of C.workers)for(const c of allConcepts(!!w.cc)){const a=r2(w.r.amounts[c.h]||0);if(a&&!codeFor(c.h,!!w.cc))sinCod[c.h]=(sinCod[c.h]||0)+a}
    return {ruc:S.ruc,periodo:periodKey(),archivo:$("#planillaName").textContent,trabajadores:C.workers.length,sinPlanilla:!!C.sheet.sinPlanilla,
      criticas:C.workers.flatMap(w=>w.alerts.filter(a=>a.t==="bad").map(a=>`${w.r.nombre}: ${a.m}`)),
      avisos:C.workers.flatMap(w=>w.alerts.filter(a=>a.t==="warn").map(a=>`${w.r.nombre}: ${a.m}`)),
      sinCodigo:Object.entries(sinCod).map(([h,t])=>({h,t:r2(t)})),
      rhTotal:rh.length,rhDeclarados:ok.length,rhSinNumero:ok.filter(x=>!x.numero).length,
      rhSinRetencion:ok.filter(x=>num(x.monto)>1500&&x.ret==="0").map(x=>`${x.ap} ${x.am} ${x.no}`.trim()),
      ceses:C.workers.filter(w=>w.r.baja&&w.r.baja.m===S.month&&w.r.baja.y===S.year).map(w=>`${w.r.nombre} (${dstr(w.r.baja)})`),
      ingresos:C.workers.filter(w=>w.r.alta&&w.r.alta.m===S.month&&w.r.alta.y===S.year).map(w=>`${w.r.nombre} (${dstr(w.r.alta)})`),
      trab:C.workers.map(w=>({nombre:w.r.nombre,sueldo:+w.r.sueldo||0,cc:!!w.cc,jornadaProm:+((S.settings.jornada||{}).prom)||8,asig:r2(w.lines.filter(l=>l.code==="0201").reduce((t,l)=>t+l.a,0)),diasTrab:w.diasTrab,diasPer:w.diasPer}))};
  },
  /* Datos para el asiento de planilla de CONCAR: conceptos PLAME por trabajador */
  asientoPlanilla(){
    if(!S.sheets.length||!S.ruc)return null;const C=compute();if(!C)return null;
    const sh=S.liq?(S.sheets.find(s=>s.name===S.sheetName)||S.sheets[0]):S.sheets.find(s=>s.month===S.month);
    return {ruc:S.ruc,periodo:periodKey(),archivo:$("#planillaName").textContent,wb:S.wbRef||null,hoja:sh?sh.src:null,trabajadores:C.workers.map(w=>({tipo:w.tipo,doc:w.doc,nombre:w.r.nombre,pension:w.r.pension||"",fila:w.r.row||0,lineas:w.lines.map(l=>({code:l.code,h:l.h,a:l.a}))}))};
  },
  /* Ajustes y correcciones guardados (copia, para la liquidación de Asientos CONCAR) */
  guardado(){return JSON.parse(JSON.stringify({ruc:S.ruc,settingsBy:S.settingsBy,over:S.over,rh:S.rh}))},
  /* Montos del PDT 601 (EsSalud, ONP, renta de 5.ª y retenciones de 4.ª) para «Declaración y pago» */
  tributosPlame(){
    if(!S.sheets.length||!S.ruc)return null;const C=compute();if(!C)return null;
    const tot=re=>r2(C.workers.reduce((s,w)=>s+w.lines.filter(l=>re.test(l.code)).reduce((t,l)=>t+l.a,0),0));
    let r4=0;try{r4=r2(rhList(C).filter(x=>x.ret==="1").reduce((t,x)=>t+num(x.monto)*.08,0))}catch(e){r4=0}
    return {ruc:S.ruc,periodo:periodKey(),essalud:tot(/^0804$/),onp:tot(/^0607$/),renta5:tot(/^0605$/),renta4:r4};
  },
  /* Lo que tiene cargado el exportador (para la barra común de empresa y periodo) */
  estado(){return {ruc:S.ruc,cargado:!!S.sheets.length,periodo:S.sheets.length?periodKey():null}},
  /* Empresa y periodo de un Excel (para la validación SUNAT) */
  detectar(wb,fname){return {empresa:detectCompany(wb,fname),periodo:findPeriod(wb,fname)}},
  normalizar:norm,
  /* Dónde se usa un código fuera del historial (avisos al eliminar) */
  usoCodigo(ruc,tipo,codigo){
    const out=[],st=S.settingsBy[ruc];
    if(st&&tipo==="concepto"){const cols=Object.entries(st.concepts||{}).filter(([h,v])=>v===codigo&&(DEFAULT_CONCEPTS.find(c=>c.h===h)||{}).code!==codigo).map(([h])=>h);if(cols.length)out.push(`la configuración de columnas (${cols.join(", ")})`)}
    if(st&&tipo==="snl"){const k=Object.entries(st.snl||{}).filter(([,v])=>v===codigo).map(([k])=>({vac:"vacaciones",faltas:"faltas",lic:"licencias",otros:"otros días"})[k]||k);if(k.length)out.push(`los códigos de días no laborados (${k.join(", ")})`)}
    if(tipo==="snl"){let n=0;for(const k in S.over)if(k.startsWith(ruc+"-"))for(const d in S.over[k])if(S.over[k][d]&&S.over[k][d].licCode===codigo)n++;if(n)out.push(`${n} corrección(es) de licencia de trabajadores`)}
    return out;
  },
  /* Quitar de memoria lo guardado de una empresa eliminada */
  olvidarEmpresa(ruc){
    delete S.settingsBy[ruc];
    for(const k of Object.keys(S.over))if(k.startsWith(ruc+"-"))delete S.over[k];
    for(const k of Object.keys(S.rh))if(k.startsWith(ruc+"-"))delete S.rh[k];
  }
};
}

/* ---------- 6. Panel principal ---------- */
const ESTADOS={pendiente:["muted","Pendiente"],generado:["info","Generado"],declarado:["ok","Declarado"],observado:["warn","Observado"]};
const chipEstado=e=>{const [c,t]=ESTADOS[e]||ESTADOS.pendiente;return `<span class="chip ${c}">${t}</span>`};
function periodoPanel(){return `${q("#dashAnio").value}${p2(q("#dashMes").value)}`}
function renderPanel(){
  if(!DB.user)return;
  {q("#heroSaludo").textContent="Bienvenido a INORDER";
   q("#heroFecha").textContent=new Date().toLocaleDateString("es-PE",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}
  const per=periodoPanel();
  const act=DB.empresas.filter(e=>e.activa);
  const delPer=DB.exportaciones.filter(x=>x.periodo===per);
  const filas=act.map(e=>({e,x:delPer.find(x=>x.ruc===e.ruc)})).sort((a,b)=>a.e.nombre.localeCompare(b.e.nombre));
  const gen=filas.filter(f=>f.x).length,dec=filas.filter(f=>f.x&&f.x.estado==="declarado").length,obs=filas.filter(f=>f.x&&f.x.estado==="observado").length;
  const ing=delPer.reduce((s,x)=>s+(+x.ingresos||0),0),qui=delPer.reduce((s,x)=>s+(+x.renta_quinta||0),0);
  const pct=n=>act.length?Math.round(n/act.length*100):0;
  q("#dashKpis").innerHTML=`
    <div><div class="eyebrow">Empresas activas</div><div class="v">${act.length}</div><div class="s">${act.filter(e=>e.porDefinir).length} con jornada por definir</div></div>
    <div><div class="eyebrow">Archivos generados</div><div class="v">${gen} / ${act.length}</div><div class="progress"><span style="width:${pct(gen)}%"></span></div></div>
    <div><div class="eyebrow">Declarados</div><div class="v">${dec} / ${act.length}</div><div class="progress"><span style="width:${pct(dec)}%;background:var(--ok)"></span></div></div>
    <div><div class="eyebrow">Ingresos declarados</div><div class="v">${money(ing)}</div><div class="s">${perLabel(per)}</div></div>
    <div><div class="eyebrow">Renta 5ta retenida</div><div class="v">${money(qui)}</div><div class="s">${obs?`${obs} periodo(s) observado(s)`:"Sin periodos observados"}</div></div>`;
  q("#dashAvanceNote").textContent=`${perLabel(per)} · ${act.length-gen} pendiente(s) de generar`;
  const filtro=q("#dashFiltro").value;
  const vis=filas.filter(f=>filtro==="todas"||(filtro==="pendiente"?!f.x:f.x&&f.x.estado===filtro));
  q("#dashTabla").innerHTML=vis.length?vis.map(({e,x})=>{const c=colorDe(e);return `<tr class="emp-row" style="--c:${c}">
    <td class="wrap"><div class="emp-cell">${punto(c)}<div><b>${escH(e.nombre)}</b><div class="note mono">${e.ruc}</div></div></div></td>
    <td>${chipEstado(x?x.estado:"pendiente")}</td>
    <td class="num">${x?x.trabajadores:"—"}</td>
    <td class="num">${x?money(x.ingresos):"—"}</td>
    <td class="num">${x?money(x.renta_quinta):"—"}</td>
    <td><div class="row" style="gap:8px;flex-wrap:nowrap"><button class="linkbtn" data-abrir="${e.ruc}">Abrir</button>${x&&x.estado!=="declarado"?`<button class="linkbtn" data-declarar="${x.id}">Marcar declarado</button>`:""}</div></td>
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="6">No hay empresas en este filtro.</td></tr>`;
  renderGrafico(per);renderVencimientos();
  const tot=DB.empresas.length;
  const fila=(t,v)=>`<div class="srow"><span>${t}</span><b>${v}</b></div>`;
  q("#dashCartera").innerHTML=fila("Empresas registradas",tot)+fila("Activas",act.length)+fila("Inactivas",tot-act.length)
    +fila("Jornada por definir",DB.empresas.filter(e=>e.porDefinir).length)+fila("Sueldos a 31 días",DB.empresas.filter(e=>e.base31).length)
    +fila("Con regla sueldo bruto / vacaciones",DB.empresas.filter(e=>e.reglaBrutoVac).length)
    +fila("Códigos PDT PLAME propios",`${DB.codigos.filter(c=>c.activo).length} en ${new Set(DB.codigos.filter(c=>c.activo).map(c=>c.ruc)).size} empresa(s)`)
    +fila("Exportaciones en el historial",DB.exportaciones.length)
    +(DB.v3?fila("Sugerencias abiertas",DB.sugerencias.filter(s=>["nuevo","en_revision"].includes(s.estado)).length):"")
    +(DB.v4?fila("Comentarios pendientes por periodo",DB.notas.filter(n=>n.estado==="pendiente").length):"");
}
/* Gráfico apilado: cada segmento es una empresa con su color */
function renderGrafico(per){
  const y=+per.slice(0,4),m=+per.slice(4);const pers=[];
  for(let i=11;i>=0;i--){const d=new Date(y,m-1-i,1);pers.push(`${d.getFullYear()}${p2(d.getMonth()+1)}`)}
  const filas=DB.exportaciones.filter(x=>pers.includes(x.periodo)&&+x.ingresos>0);
  const nombre=r=>{const e=DB.empresas.find(z=>z.ruc===r);return e?e.nombre:(filas.find(x=>x.ruc===r)||{}).empresa||r};
  const rucs=[...new Set(filas.map(x=>x.ruc))].sort((a,b)=>nombre(a).localeCompare(nombre(b)));
  const tot=pers.map(p=>filas.filter(x=>x.periodo===p).reduce((s,x)=>s+(+x.ingresos||0),0));
  const max=Math.max(...tot);
  if(!max){q("#dashChart").innerHTML=`<div class="chart-empty">Aún no hay exportaciones registradas en estos 12 periodos.</div>`;return}
  const W=560,H=240,L=8,B=28,T=22,bw=(W-L*2)/12;
  const corto=v=>v>=1e6?(v/1e6).toFixed(1)+"M":v>=1e3?Math.round(v/1e3)+"k":String(Math.round(v));
  const cols=pers.map((p,i)=>{
    const x=L+i*bw+bw*.18,w=bw*.64;let yy=H-B;let segs="";
    for(const r of rucs){const v=filas.filter(z=>z.periodo===p&&z.ruc===r).reduce((s,z)=>s+(+z.ingresos||0),0);if(!v)continue;
      const h=Math.max(1.5,(H-B-T)*v/max);yy-=h;
      segs+=`<rect class="seg" x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" style="fill:${colorRuc(r)}"><title>${escH(nombre(r))}\n${perLabel(p)}: S/ ${money(v)}</title></rect>`}
    return `<g>${p===per?`<rect class="sel-col" x="${(L+i*bw+2).toFixed(1)}" y="4" width="${(bw-4).toFixed(1)}" height="${H-B-2}" rx="5"></rect>`:""}${segs}
      ${tot[i]?`<text class="val" x="${(x+w/2).toFixed(1)}" y="${(yy-5).toFixed(1)}" text-anchor="middle">${corto(tot[i])}</text>`:""}
      <text x="${(x+w/2).toFixed(1)}" y="${H-10}" text-anchor="middle"${p===per?' class="cur"':""}>${MESES_UI[+p.slice(4)-1].slice(0,3)}${p.slice(4)==="01"||i===0?" "+p.slice(2,4):""}</text></g>`}).join("");
  q("#dashChart").innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ingresos declarados por periodo y empresa"><line class="axis" x1="${L}" x2="${W-L}" y1="${H-B}" y2="${H-B}"></line>${cols}</svg>`;
  const delPer=rucs.map(r=>({r,v:filas.filter(z=>z.periodo===per&&z.ruc===r).reduce((s,z)=>s+(+z.ingresos||0),0)})).filter(z=>z.v).sort((a,b)=>b.v-a.v);
  q("#dashLeyenda").innerHTML=delPer.length?delPer.map(z=>`<span>${punto(colorRuc(z.r))}${escH(nombre(z.r))} · ${money(z.v)}</span>`).join(""):`<span class="note">Sin exportaciones en ${perLabel(per)}.</span>`;
}
async function marcarDeclarado(id){
  const {data,error}=await sb.from("exportaciones").update({estado:"declarado"}).eq("id",id).select().single();
  if(error){aviso(mensajeError(error));return}
  const i=DB.exportaciones.findIndex(x=>x.id===id);if(i>=0)DB.exportaciones[i]=data;
  aviso(`${data.empresa}: ${perLabel(data.periodo)} marcado como declarado`);renderPanel();renderHistorial();renderCtx();
}

/* ---------- 7. Empresas ---------- */
const codigosDe=ruc=>DB.codigos.filter(c=>c.ruc===ruc);
function renderEmpresas(){
  if(!DB.user)return;
  const t=q("#empBuscar").value.trim().toUpperCase(),f=q("#empFiltro").value;
  const lista=DB.empresas.filter(e=>{
    if(f==="activas"&&!e.activa)return false;if(f==="inactivas"&&e.activa)return false;
    if(f==="pordefinir"&&!e.porDefinir)return false;if(f==="regla"&&!(e.base31||e.reglaBrutoVac))return false;
    if(f==="codigos"&&!codigosDe(e.ruc).length)return false;
    return !t||e.nombre.toUpperCase().includes(t)||e.ruc.includes(t)||e.alias.toUpperCase().includes(t);
  }).sort((a,b)=>a.nombre.localeCompare(b.nombre));
  q("#empConteo").textContent=`${lista.length} de ${DB.empresas.length} empresa(s)`;
  {const th=q("#empVenceTh");if(th&&CTX.periodo)th.textContent=`Vence ${MES_CORTO[+CTX.periodo.slice(4)-1]}`;}
  q("#empTabla").innerHTML=lista.length?lista.map(e=>{const c=colorDe(e),n=codigosDe(e.ruc).length;return `<tr class="emp-row" style="--c:${c}">
    <td class="mono">${e.ruc}${rucValido(e.ruc)?"":' <span class="chip warn" title="El dígito verificador no coincide">verificar</span>'}</td>${celdasVence(e)}
    <td class="wrap" style="min-width:200px"><div class="emp-cell">${LOGOS.url[e.ruc]?marca(e,true):punto(c,"Color "+c.toUpperCase())}<div><b>${escH(e.nombre)}</b>${e.nueva?' <span class="chip warn">completar datos</span>':""}</div></div></td>
    <td class="wrap">${e.alias?e.alias.split("|").filter(Boolean).map(a=>`<span class="chip muted">${escH(a)}</span>`).join(""):"—"}</td>
    <td class="num">${e.lv==null?"—":e.lv}</td>
    <td class="num">${e.sab==null?"—":e.sab}</td>
    <td class="wrap">${e.porDefinir?'<span class="chip warn">jornada por definir</span>':""}${e.base31?'<span class="chip info">31 días</span>':""}${e.reglaBrutoVac?'<span class="chip info">bruto / vac. pagadas</span>':""}${e.igvJusto?'<span class="chip ok">IGV Justo</span>':""}${e.regimen?`<span class="chip info">${escH(REG_TXT[e.regimen])}</span>`:""}${e.conTrab===false?'<span class="chip muted">sin trabajadores</span>':""}${e.responsable?`<span class="chip muted" title="Responsable">${escH(nomCorto(e.responsable)||e.responsable)}</span>`:""}</td>
    <td class="num"><button class="linkbtn" data-ver-codigos="${e.ruc}" title="Ver o agregar códigos PDT PLAME de esta empresa">${n||"+"}</button></td>
    <td>${e.activa?'<span class="chip ok">Activa</span>':'<span class="chip muted">Inactiva</span>'}</td>
    <td><div class="row" style="gap:10px;flex-wrap:nowrap"><button class="linkbtn" data-emp-edit="${e.ruc}">Editar</button><button class="linkbtn bad" data-emp-del="${e.ruc}">Eliminar</button></div></td>
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="11">${DB.empresas.length?"Ninguna empresa coincide con la búsqueda.":"Aún no hay empresas. Usa «+ Nueva empresa»."}</td></tr>`;
}
let empEditando=null,empConfirmarRuc=false;
/* Paleta completa para las empresas: 20 familias de color × 7 tonos (de claro a oscuro).
   Además se puede elegir cualquier color con el selector o escribiendo su código (#RRGGBB). */
const PALETA_FAMILIAS=[
  ["Rojo",["#fca5a5","#f87171","#ef4444","#dc2626","#b91c1c","#991b1b","#7f1d1d"]],
  ["Rosa",["#fda4af","#fb7185","#f43f5e","#e11d48","#be123c","#9f1239","#881337"]],
  ["Fucsia",["#f9a8d4","#f472b6","#ec4899","#db2777","#be185d","#9d174d","#831843"]],
  ["Magenta",["#f0abfc","#e879f9","#d946ef","#c026d3","#a21caf","#86198f","#701a75"]],
  ["Morado",["#d8b4fe","#c084fc","#a855f7","#9333ea","#7e22ce","#6b21a8","#581c87"]],
  ["Violeta",["#c4b5fd","#a78bfa","#8b5cf6","#7c3aed","#6d28d9","#5b21b6","#4c1d95"]],
  ["Índigo",["#a5b4fc","#818cf8","#6366f1","#4f46e5","#4338ca","#3730a3","#312e81"]],
  ["Azul",["#93c5fd","#60a5fa","#3b82f6","#2563eb","#1d4ed8","#1e40af","#1e3a8a"]],
  ["Celeste",["#7dd3fc","#38bdf8","#0ea5e9","#0284c7","#0369a1","#075985","#0c4a6e"]],
  ["Cian",["#67e8f9","#22d3ee","#06b6d4","#0891b2","#0e7490","#155e75","#164e63"]],
  ["Turquesa",["#5eead4","#2dd4bf","#14b8a6","#0d9488","#0f766e","#115e59","#134e4a"]],
  ["Esmeralda",["#6ee7b7","#34d399","#10b981","#059669","#047857","#065f46","#064e3b"]],
  ["Verde",["#86efac","#4ade80","#22c55e","#16a34a","#15803d","#166534","#14532d"]],
  ["Lima",["#bef264","#a3e635","#84cc16","#65a30d","#4d7c0f","#3f6212","#365314"]],
  ["Amarillo",["#fde047","#facc15","#eab308","#ca8a04","#a16207","#854d0e","#713f12"]],
  ["Ámbar",["#fcd34d","#fbbf24","#f59e0b","#d97706","#b45309","#92400e","#78350f"]],
  ["Naranja",["#fdba74","#fb923c","#f97316","#ea580c","#c2410c","#9a3412","#7c2d12"]],
  ["Marrón",["#d6b38f","#c08f5f","#a47148","#8b5a2b","#6f4518","#5a3714","#3f2610"]],
  ["Gris azulado",["#cbd5e1","#94a3b8","#64748b","#475569","#334155","#1e293b","#0f172a"]],
  ["Gris",["#d6d3d1","#a8a29e","#78716c","#57534e","#44403c","#292524","#1c1917"]]
];
const TONOS=["muy claro","claro","medio claro","medio","medio oscuro","oscuro","muy oscuro"];
function nombreColor(c){for(const [n,ts] of PALETA_FAMILIAS){const i=ts.indexOf(c);if(i>=0)return `${n} ${TONOS[i]}`}return "Color personalizado"}
function colorLibre(){const usados=new Set(DB.empresas.map(e=>colorDe(e)));return PALETA.find(c=>!usados.has(c))||PALETA[DB.empresas.length%PALETA.length]}
function elegirColor(c,desdeHex){
  c=String(c).toLowerCase();if(!esColor(c))return;
  q("#feColor").value=c;q("#feColorHex").textContent=`${nombreColor(c)} · ${c.toUpperCase()}`;
  if(!desdeHex)q("#feColorHexIn").value=c.toUpperCase();
  const usa=DB.empresas.filter(x=>x!==empEditando&&colorDe(x)===c).map(x=>x.nombre);
  q("#feColorUso").textContent=usa.length?`Este color ya lo usa${usa.length>1?"n":""}: ${usa.slice(0,3).join(", ")}${usa.length>3?"…":""}. Puedes usarlo igual o elegir otro tono.`:"";
  const pv=q("#fePreview");pv.style.setProperty("--c",c);pv.style.setProperty("--t",textoSobre(c));
  pv.textContent=(q("#feNombre").value.trim()||"Vista previa de la empresa").toUpperCase();
  qa("#feSwatches .swatch").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.swatch===c)));
}
function abrirFormEmpresa(ruc){
  const f=q("#formEmpresa");limpiarErrores(f);q("#feAviso").hidden=true;empConfirmarRuc=false;
  const e=ruc?DB.empresas.find(x=>x.ruc===ruc):null;empEditando=e;
  q("#dlgEmpTitulo").textContent=e?"Editar empresa":"Nueva empresa";
  q("#feRuc").value=e?e.ruc:"";q("#feRuc").disabled=!!e;
  q("#feNombre").value=e?(e.nueva&&/^RUC \d{11}$/.test(e.nombre)?"":e.nombre):"";
  q("#feAlias").value=e?e.alias:"";q("#feLv").value=e&&e.lv!=null?e.lv:"";q("#feSab").value=e&&e.sab!=null?e.sab:"";
  q("#feBase31").checked=!!(e&&e.base31);q("#feIgvJusto").checked=!!(e&&e.igvJusto);q("#feIgvJusto").closest("label").hidden=!DB.v10;llenarFicha(e);q("#feRegla").checked=!!(e&&e.reglaBrutoVac);q("#feActiva").value=!e||e.activa?"1":"0";
  q("#feGuardar").textContent="Guardar empresa";
  {const usados=new Map();for(const x of DB.empresas)if(x!==e){const c=colorDe(x);usados.set(c,[...(usados.get(c)||[]),x.nombre])}
   q("#feSwatches").innerHTML=PALETA_FAMILIAS.map(([n,ts])=>`<div class="sw-fam" role="group" aria-label="${n}">${ts.map((c,i)=>{const u=usados.get(c);return `<button type="button" class="swatch${u?" usado":""}" style="--c:${c}" data-swatch="${c}" title="${n} ${TONOS[i]} · ${c.toUpperCase()}${u?` · lo usa ${escH(u.join(", "))}`:""}" aria-label="${n} ${TONOS[i]}${u?", en uso":""}" aria-pressed="false"></button>`}).join("")}</div>`).join("");}
  q("#feColorWrap").hidden=!DB.v2;
  elegirColor(e?colorDe(e):colorLibre());renderLogoForm();
  q("#dlgEmpresa").showModal();(e?q("#feNombre"):q("#feRuc")).focus();
}
async function guardarEmpresa(ev){
  ev.preventDefault();const f=q("#formEmpresa");limpiarErrores(f);
  const ruc=q("#feRuc").value.replace(/\D/g,""),nombre=q("#feNombre").value.trim().replace(/\s+/g," ").toUpperCase();
  const alias=q("#feAlias").value.split("|").map(x=>x.trim().toUpperCase()).filter(Boolean).join("|");
  const lvT=q("#feLv").value.trim(),sabT=q("#feSab").value.trim();let ok=true;
  if(!empEditando){
    if(!/^\d{11}$/.test(ruc)){marcarError(f,"ruc","El RUC debe tener 11 dígitos.");ok=false}
    else if(DB.empresas.some(e=>e.ruc===ruc)){marcarError(f,"ruc","Ya existe una empresa con este RUC.");ok=false}
  }
  if(!nombre){marcarError(f,"nombre","Escribe la razón social.");ok=false}
  const horas=(t,c)=>{if(t==="")return null;const v=+t;if(!isFinite(v)||v<0||v>24){marcarError(f,c,"Debe estar entre 0 y 24 horas.");ok=false;return null}return v};
  const lv=horas(lvT,"lv"),sab=horas(sabT,"sab");
  if(lvT===""&&sabT!==""){marcarError(f,"lv","Completa también las horas de lunes a viernes, o deja ambas vacías.");ok=false}
  const color=q("#feColor").value.toLowerCase();
  if(DB.v2&&!esColor(color)){marcarError(f,"color","Elige un color.");ok=false}
  if(!ok)return;
  if(!empEditando&&!rucValido(ruc)&&!empConfirmarRuc){
    empConfirmarRuc=true;const a=q("#feAviso");a.hidden=false;
    a.textContent="El dígito verificador de este RUC no coincide. Revisa el número; si es correcto, vuelve a pulsar «Guardar de todos modos».";
    q("#feGuardar").textContent="Guardar de todos modos";return;
  }
  const datos={ruc:empEditando?empEditando.ruc:ruc,nombre,alias,lv,sab,base31:q("#feBase31").checked,reglaBrutoVac:q("#feRegla").checked,activa:q("#feActiva").value==="1",color,igvJusto:q("#feIgvJusto").checked,...fichaForm()};
  const btn=q("#feGuardar");btn.disabled=true;
  try{
    const fila=filaDeEmp(datos);
    const {data,error}=empEditando
      ?await sb.from("empresas").update(fila).eq("ruc",datos.ruc).select().single()
      :await sb.from("empresas").insert(fila).select().single();
    if(error)throw error;
    const nueva=empDeFila(data);
    if(empEditando)Object.assign(empEditando,nueva,{nueva:false});else DB.empresas.push(nueva);
    if(typeof olvidarAud==="function")olvidarAud(nueva.ruc);
    q("#dlgEmpresa").close();
    aviso(empEditando?`Se actualizó ${nueva.nombre}`:`Se registró ${nueva.nombre}`);
    ENGINE.empresasCambiaron();renderEmpresas();renderPanel();renderFiltrosHistorial();renderHistorial();renderFiltrosCodigos();renderCodigos();
  }catch(err){const a=q("#feAviso");a.hidden=false;a.textContent=mensajeError(err)}
  finally{btn.disabled=false}
}
async function eliminarEmpresa(ruc){
  const e=DB.empresas.find(x=>x.ruc===ruc);if(!e)return;
  const ok=await confirmar("Eliminar empresa",`Se eliminará ${e.nombre} (RUC ${e.ruc}) junto con su configuración de conceptos y jornada, sus códigos PDT PLAME propios y las correcciones guardadas de todos sus periodos. El historial de exportaciones se conserva. Esta acción no se puede deshacer. Si solo quieres ocultarla, edítala y márcala como inactiva.`,"Eliminar empresa");
  if(!ok)return;
  await guardarAhora();
  const {error}=await sb.from("empresas").delete().eq("ruc",ruc);
  if(error){aviso(mensajeError(error));return}
  DB.empresas.splice(DB.empresas.indexOf(e),1);
  for(let i=DB.codigos.length-1;i>=0;i--)if(DB.codigos[i].ruc===ruc)DB.codigos.splice(i,1);
  ENGINE.olvidarEmpresa(ruc);olvidarSnapshot(ruc);ENGINE.empresasCambiaron();
  aviso(`Se eliminó ${e.nombre}`);renderEmpresas();renderPanel();renderFiltrosHistorial();renderFiltrosCodigos();renderCodigos();
}

/* ---------- 8. Historial ---------- */
function renderFiltrosHistorial(){
  const se=q("#histEmpresa"),va=se.value;
  const rucs=[...new Map([...DB.exportaciones.map(x=>[x.ruc,x.empresa]),...DB.empresas.map(e=>[e.ruc,e.nombre])])].sort((a,b)=>a[1].localeCompare(b[1]));
  se.innerHTML=`<option value="">Todas</option>`+rucs.map(([r,n])=>`<option value="${r}">${escH(n)}</option>`).join("");se.value=rucs.some(([r])=>r===va)?va:"";
  const sa=q("#histAnio"),vy=sa.value;
  const anios=[...new Set(DB.exportaciones.map(x=>x.periodo.slice(0,4)))].sort().reverse();
  sa.innerHTML=`<option value="">Todos</option>`+anios.map(a=>`<option>${a}</option>`).join("");sa.value=anios.includes(vy)?vy:"";
}
function historialFiltrado(){
  const t=q("#histBuscar").value.trim().toUpperCase(),r=q("#histEmpresa").value,a=q("#histAnio").value,e=q("#histEstado").value;
  return DB.exportaciones.filter(x=>(!r||x.ruc===r)&&(!a||x.periodo.startsWith(a))&&(!e||x.estado===e)
    &&(!t||x.empresa.toUpperCase().includes(t)||x.ruc.includes(t)||String(x.nota||"").toUpperCase().includes(t)))
    .sort((a,b)=>b.periodo.localeCompare(a.periodo)||a.empresa.localeCompare(b.empresa));
}
function renderHistorial(){
  if(!DB.user)return;
  const l=historialFiltrado();
  q("#histConteo").textContent=`${l.length} registro(s)`;
  const listaCod=x=>(x.codigos_usados||[]).map(u=>`${u.codigo} ${u.descripcion||""}`.trim()).join("\n");
  q("#histTabla").innerHTML=l.length?l.map(x=>{const c=colorRuc(x.ruc),nc=(x.codigos_usados||[]).length;return `<tr class="emp-row" style="--c:${c}">
    <td class="mono">${perCorto(x.periodo)}</td>
    <td class="wrap" style="min-width:180px"><div class="emp-cell">${punto(c)}<div><b>${escH(x.empresa)}</b><div class="note mono">${x.ruc}</div></div></div></td>
    <td class="num">${x.trabajadores}</td><td class="num">${money(x.ingresos)}</td><td class="num">${money(x.renta_quinta)}</td>
    <td class="num">${x.recibos}</td><td class="num">${x.observaciones}</td>
    <td class="num">${nc?`<span class="has-tip" title="${escH(listaCod(x))}">${nc}</span>`:'<span class="note">—</span>'}</td>
    <td>${chipEstado(x.estado)}</td>
    <td class="wrap" style="min-width:140px;max-width:260px">${escH(x.nota||"")||'<span class="note">—</span>'}</td>
    <td class="note">${fechaHora(x.actualizado_en)}</td>
    <td><div class="row" style="gap:10px;flex-wrap:nowrap"><button class="linkbtn" data-hist-edit="${x.id}">Editar</button><button class="linkbtn bad" data-hist-del="${x.id}">Eliminar</button></div></td>
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="12">${DB.exportaciones.length?"Ningún registro coincide con los filtros.":"Aún no hay exportaciones. Se registran solas al descargar el ZIP en «Liquidación y PLAME»."}</td></tr>`;
  const s=k=>l.reduce((a,x)=>a+(+x[k]||0),0);
  q("#histPie").innerHTML=l.length?`<tr><th colspan="2">Totales de la selección</th><th class="num">${s("trabajadores")}</th><th class="num">${money(s("ingresos"))}</th><th class="num">${money(s("renta_quinta"))}</th><th class="num">${s("recibos")}</th><th class="num">${s("observaciones")}</th><th colspan="5"></th></tr>`:"";
}
let histEditando=null;
function abrirFormHist(id){
  const f=q("#formHist");limpiarErrores(f);
  const x=id?DB.exportaciones.find(r=>r.id===id):null;histEditando=x;
  q("#dlgHistTitulo").textContent=x?"Editar registro":"Registro manual";
  const se=q("#fhEmpresa");
  se.innerHTML=`<option value="">Elige la empresa</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)} · ${e.ruc}</option>`).join("")
    +(x&&!DB.empresas.some(e=>e.ruc===x.ruc)?`<option value="${x.ruc}">${escH(x.empresa)} · ${x.ruc}</option>`:"");
  const hoy=new Date(),prev=new Date(hoy.getFullYear(),hoy.getMonth()-1,1);
  se.value=x?x.ruc:"";se.disabled=!!x;
  q("#fhMes").value=x?+x.periodo.slice(4):prev.getMonth()+1;q("#fhMes").disabled=!!x;
  q("#fhAnio").value=x?x.periodo.slice(0,4):prev.getFullYear();q("#fhAnio").disabled=!!x;
  q("#fhTrab").value=x?x.trabajadores:0;q("#fhRec").value=x?x.recibos:0;q("#fhIng").value=x?x.ingresos:"0.00";q("#fhQuinta").value=x?x.renta_quinta:"0.00";
  q("#fhObs").value=x?x.observaciones:0;q("#fhEstado").value=x?x.estado:"declarado";q("#fhNota").value=x?x.nota||"":"";
  q("#fhAyuda").textContent=x?"La empresa y el periodo no se pueden cambiar; si se registró mal, elimínalo y crea otro.":"Los registros se crean solos al descargar el ZIP. Usa el registro manual para periodos declarados fuera de la herramienta.";
  q("#dlgHist").showModal();
}
async function guardarHist(ev){
  ev.preventDefault();const f=q("#formHist");limpiarErrores(f);let ok=true;
  const ruc=q("#fhEmpresa").value,anio=+q("#fhAnio").value,mes=+q("#fhMes").value;
  if(!ruc){marcarError(f,"empresa","Elige una empresa.");ok=false}
  if(!(anio>=2020&&anio<=2099)){marcarError(f,"anio","Año entre 2020 y 2099.");ok=false}
  const entero=(id,c)=>{const v=+q(id).value;if(!Number.isInteger(v)||v<0){marcarError(f,c,"Número entero mayor o igual a 0.");ok=false}return v};
  const monto=(id,c)=>{const v=Math.round(+q(id).value*100)/100;if(!isFinite(v)||v<0||q(id).value===""){marcarError(f,c,"Monto mayor o igual a 0.");ok=false}return v};
  const fila={trabajadores:entero("#fhTrab","trab"),recibos:entero("#fhRec","rec"),ingresos:monto("#fhIng","ing"),renta_quinta:monto("#fhQuinta","quinta"),
    observaciones:Math.max(0,Math.round(+q("#fhObs").value||0)),estado:q("#fhEstado").value,nota:q("#fhNota").value.trim().slice(0,300)};
  const periodo=`${anio}${p2(mes)}`;
  if(ok&&!histEditando&&DB.exportaciones.some(x=>x.ruc===ruc&&x.periodo===periodo)){marcarError(f,"empresa",`Ya hay un registro de esta empresa para ${perLabel(periodo)}: edítalo en la tabla.`);ok=false}
  if(!ok)return;
  let res;
  if(histEditando)res=await sb.from("exportaciones").update(fila).eq("id",histEditando.id).select().single();
  else{const e=DB.empresas.find(x=>x.ruc===ruc);res=await sb.from("exportaciones").insert({...fila,ruc,periodo,empresa:e?e.nombre:ruc,archivo:"(registro manual)"}).select().single()}
  if(res.error){aviso(mensajeError(res.error));return}
  const i=DB.exportaciones.findIndex(x=>x.id===res.data.id);if(i>=0)DB.exportaciones[i]=res.data;else DB.exportaciones.push(res.data);
  q("#dlgHist").close();aviso(histEditando?"Registro actualizado":"Registro agregado");
  renderFiltrosHistorial();renderHistorial();renderPanel();
}
async function eliminarHist(id){
  const x=DB.exportaciones.find(r=>r.id===id);if(!x)return;
  if(!await confirmar("Eliminar registro",`Se eliminará del historial la exportación de ${x.empresa} de ${perLabel(x.periodo)}. Los archivos ya descargados no se ven afectados. Esta acción no se puede deshacer.`,"Eliminar registro"))return;
  const {error}=await sb.from("exportaciones").delete().eq("id",id);
  if(error){aviso(mensajeError(error));return}
  DB.exportaciones.splice(DB.exportaciones.indexOf(x),1);aviso("Registro eliminado");
  renderFiltrosHistorial();renderHistorial();renderPanel();
}
function csvHistorial(){
  const l=historialFiltrado();if(!l.length){aviso("No hay registros para el reporte");return}
  const c=v=>{const s=String(v??"");return /[",\n;]/.test(s)?`"${s.replace(/"/g,'""')}"`:s};
  const filas=[["Periodo","RUC","Empresa","Color","Trabajadores","Ingresos","Renta 5ta","Recibos 4ta","Observaciones","Estado","Nota","Códigos usados","Archivo","Actualizado"]]
    .concat(l.map(x=>[perCorto(x.periodo),x.ruc,x.empresa,colorRuc(x.ruc).toUpperCase(),x.trabajadores,(+x.ingresos).toFixed(2),(+x.renta_quinta).toFixed(2),x.recibos,x.observaciones,ESTADOS[x.estado][1],x.nota||"",
      (x.codigos_usados||[]).map(u=>`${u.codigo} ${u.descripcion||""}`.trim()).join(" | "),x.archivo,fechaHora(x.actualizado_en)]));
  descargar(new Blob(["﻿"+filas.map(r=>r.map(c).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),`historial_plame_${new Date().toISOString().slice(0,10)}.csv`);
}

/* ---------- 8b. Códigos PDT PLAME por empresa ----------
   Cada código pertenece a UNA empresa (tabla codigos_plame). Los de tipo
   «concepto» con una columna del Excel hacen que esa columna se declare con
   ese código en esa empresa; los de tipo «snl» se ofrecen como código de
   licencia o de días no laborados. Un código que ya aparece en el historial
   no se puede eliminar (solo desactivar) ni cambiar de número. */
const TIPO_COD={concepto:["info","Concepto · tabla 22"],snl:["muted","Día no laborado · tabla 21"]};
const nombreEmp=ruc=>{const e=DB.empresas.find(x=>x.ruc===ruc);return e?e.nombre:ruc};
const usosHistorial=(ruc,tipo,codigo)=>DB.exportaciones.filter(x=>x.ruc===ruc&&(x.codigos_usados||[]).some(u=>u.tipo===tipo&&u.codigo===codigo));
const baseDe=(tipo,codigo)=>{const b=ENGINE?ENGINE.catalogoBase()[tipo].find(x=>x[0]===codigo):null;return b?b[1]:""};
function renderFiltrosCodigos(){
  const se=q("#codEmpresa"),va=se.value;
  se.innerHTML=`<option value="">Todas las empresas</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)}</option>`).join("");
  se.value=DB.empresas.some(e=>e.ruc===va)?va:"";
}
function codigosFiltrados(){
  const t=q("#codBuscar").value.trim().toUpperCase(),r=q("#codEmpresa").value,tp=q("#codTipo").value,es=q("#codEstado").value;
  return DB.codigos.filter(c=>(!r||c.ruc===r)&&(!tp||c.tipo===tp)&&(!es||(es==="activos"?c.activo:!c.activo))
    &&(!t||c.codigo.includes(t)||c.descripcion.toUpperCase().includes(t)||String(c.columna_excel||"").toUpperCase().includes(t)||nombreEmp(c.ruc).toUpperCase().includes(t)))
    .sort((a,b)=>nombreEmp(a.ruc).localeCompare(nombreEmp(b.ruc))||a.tipo.localeCompare(b.tipo)||a.codigo.localeCompare(b.codigo));
}
function renderCodigos(){
  if(!DB.user)return;
  q("#codSinV2").hidden=DB.v2;q("#codNuevo").disabled=!DB.v2;
  const l=codigosFiltrados();
  q("#codConteo").textContent=`${l.length} de ${DB.codigos.length} código(s) · ${new Set(DB.codigos.map(c=>c.ruc)).size} empresa(s) con códigos propios`;
  q("#codTabla").innerHTML=l.length?l.map(c=>{const col=colorRuc(c.ruc),u=usosHistorial(c.ruc,c.tipo,c.codigo),b=baseDe(c.tipo,c.codigo),[tc,tt]=TIPO_COD[c.tipo];return `<tr class="emp-row${c.activo?"":" inactivo"}" style="--c:${col}">
    <td class="wrap" style="min-width:170px"><div class="emp-cell">${punto(col)}<div><b>${escH(nombreEmp(c.ruc))}</b><div class="note mono">${c.ruc}</div></div></div></td>
    <td><span class="chip ${tc}">${tt}</span></td>
    <td class="mono"><b>${c.codigo}</b></td>
    <td class="wrap" style="min-width:200px">${escH(c.descripcion)}${b?`<div class="note">Catálogo base: ${escH(b)}</div>`:'<div class="note">Código nuevo (no está en el catálogo base)</div>'}</td>
    <td class="wrap mono" style="max-width:220px">${c.columna_excel?escH(c.columna_excel):'<span class="note">—</span>'}</td>
    <td>${c.activo?'<span class="chip ok">Activo</span>':'<span class="chip muted">Inactivo</span>'}</td>
    <td class="num">${u.length?`<span class="has-tip" title="${escH(u.map(x=>perLabel(x.periodo)).join("\n"))}">${u.length}</span>`:'<span class="note">—</span>'}</td>
    <td><div class="row" style="gap:10px;flex-wrap:nowrap"><button class="linkbtn" data-cod-edit="${c.id}">Editar</button><button class="linkbtn" data-cod-toggle="${c.id}">${c.activo?"Desactivar":"Activar"}</button><button class="linkbtn bad" data-cod-del="${c.id}">Eliminar</button></div></td>
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="8">${!DB.v2?"Ejecuta la actualización de la base de datos para usar esta sección.":DB.codigos.length?"Ningún código coincide con los filtros.":"Aún no hay códigos propios. Usa «+ Nuevo código» para agregar el primero."}</td></tr>`;
  renderCatalogoBase();
}
function renderCatalogoBase(){
  if(!ENGINE)return;const cat=ENGINE.catalogoBase(),t=q("#codBuscar").value.trim().toUpperCase();
  const f=l=>l.filter(([c,d])=>!t||c.includes(t)||d.toUpperCase().includes(t));
  const fila=([c,d])=>`<tr><td class="mono"><b>${c}</b></td><td class="wrap">${escH(d)}</td></tr>`;
  const tabla=(l)=>l.length?l.map(fila).join(""):`<tr class="empty-row"><td colspan="2">Sin coincidencias.</td></tr>`;
  /* Tabla 22 agrupada por casillas (ingresos, tributos, descuentos, aportes…) */
  const lc=f(cat.concepto);let html="",g0=null;
  for(const x of lc){const g=ENGINE.grupoT22(x[0]);if(g!==g0){html+=`<tr class="grp"><th colspan="2">${escH(g)}</th></tr>`;g0=g}html+=fila(x)}
  q("#codBaseConceptos").innerHTML=lc.length?html:tabla([]);q("#codBaseSnl").innerHTML=tabla(f(cat.snl));
  q("#codBaseConteo").textContent=`${lc.length} de ${cat.concepto.length} conceptos`;
}
let codEditando=null;
function ayudaCodigo(){
  const tipo=q("#fcTipo").value,cod=q("#fcCodigo").value.trim(),ruc=q("#fcEmpresa").value;
  q("#fcCodigo").maxLength=tipo==="concepto"?4:2;q("#fcCodigo").placeholder=tipo==="concepto"?"Ej.: 0918":"Ej.: 16";
  q("#fcColumnaWrap").hidden=tipo!=="concepto";
  const completo=cod.length===(tipo==="concepto"?4:2);
  const a=q("#fcAyuda"),b=completo?baseDe(tipo,cod):"";
  const otras=completo?DB.codigos.filter(c=>c.tipo===tipo&&c.codigo===cod&&c.ruc!==ruc):[];
  const msgs=[];
  if(b)msgs.push(`Este código ya existe en el catálogo base como «${b}». Al registrarlo aquí, esta empresa usará tu descripción.`);
  else if(completo)msgs.push("Código nuevo: no está en el catálogo base del sistema.");
  if(otras.length)msgs.push(`También lo usa: ${otras.map(c=>nombreEmp(c.ruc)).join(", ")}. Cada empresa conserva su propia versión.`);
  a.hidden=!msgs.length;a.textContent=msgs.join(" ");
}
function abrirFormCodigo(id,rucPre){
  if(!DB.v2){aviso("Primero ejecuta la actualización de la base de datos (supabase_actualizacion_v2.sql).");return}
  const f=q("#formCodigo");limpiarErrores(f);q("#fcAviso").hidden=true;
  const c=id?DB.codigos.find(x=>x.id===id):null;codEditando=c;
  q("#dlgCodTitulo").textContent=c?"Editar código PDT PLAME":"Nuevo código PDT PLAME";
  const se=q("#fcEmpresa");
  se.innerHTML=`<option value="">Elige la empresa</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)} · ${e.ruc}${e.activa?"":" (inactiva)"}</option>`).join("");
  se.value=c?c.ruc:(rucPre||q("#codEmpresa").value||"");se.disabled=!!c;
  q("#fcTipo").value=c?c.tipo:"concepto";q("#fcTipo").disabled=!!c;
  q("#fcCodigo").value=c?c.codigo:"";q("#fcDescripcion").value=c?c.descripcion:"";
  q("#fcColumna").value=c?c.columna_excel||"":"";q("#fcActivo").value=!c||c.activo?"1":"0";
  const usos=c?usosHistorial(c.ruc,c.tipo,c.codigo).length:0;
  q("#fcCodigo").disabled=usos>0;
  q("#fcBloqueo").hidden=!usos;q("#fcBloqueo").textContent=usos?`Este código aparece en ${usos} exportación(es) del historial: puedes cambiar la descripción, la columna o el estado, pero no el número.`:"";
  ayudaCodigo();q("#dlgCodigo").showModal();(c?q("#fcDescripcion"):se.value?q("#fcCodigo"):se).focus();
}
async function guardarCodigo(ev){
  ev.preventDefault();const f=q("#formCodigo");limpiarErrores(f);q("#fcAviso").hidden=true;let ok=true;
  const ruc=q("#fcEmpresa").value,tipo=q("#fcTipo").value,largo=tipo==="concepto"?4:2;
  const crudo=q("#fcCodigo").value.trim(),descripcion=q("#fcDescripcion").value.trim().replace(/\s+/g," ");
  const columna=tipo==="concepto"?q("#fcColumna").value.trim().replace(/\s+/g," ").toUpperCase():"";
  const activo=q("#fcActivo").value==="1";
  if(!ruc){marcarError(f,"empresa","Elige la empresa a la que pertenece el código.");ok=false}
  if(!new RegExp(`^\\d{${largo}}$`).test(crudo)){marcarError(f,"codigo",tipo==="concepto"?"El código de concepto tiene exactamente 4 dígitos (tabla 22), por ejemplo 0918.":"El código de día no laborado tiene exactamente 2 dígitos (tabla 21), por ejemplo 16.");ok=false}
  const codigo=crudo;
  if(!descripcion){marcarError(f,"descripcion","Escribe la descripción o denominación del código.");ok=false}
  else if(descripcion.length>150){marcarError(f,"descripcion","Máximo 150 caracteres.");ok=false}
  if(ok&&DB.codigos.some(c=>c!==codEditando&&c.ruc===ruc&&c.tipo===tipo&&c.codigo===codigo)){marcarError(f,"codigo","Esta empresa ya tiene registrado ese código.");ok=false}
  const nCol=ENGINE.normalizar(columna);
  if(ok&&columna&&activo&&DB.codigos.some(c=>c!==codEditando&&c.ruc===ruc&&c.tipo==="concepto"&&c.activo&&ENGINE.normalizar(c.columna_excel)===nCol)){marcarError(f,"columna","Otro código activo de esta empresa ya usa esa columna.");ok=false}
  if(ok&&codEditando&&codEditando.codigo!==codigo&&usosHistorial(codEditando.ruc,codEditando.tipo,codEditando.codigo).length){marcarError(f,"codigo","Este código ya está en el historial: no se puede cambiar el número.");ok=false}
  if(!ok)return;
  const fila={descripcion,columna_excel:columna,activo};
  const btn=q("#fcGuardar");btn.disabled=true;
  try{
    const {data,error}=codEditando
      ?await sb.from("codigos_plame").update({...fila,codigo}).eq("id",codEditando.id).select().single()
      :await sb.from("codigos_plame").insert({...fila,ruc,tipo,codigo}).select().single();
    if(error)throw error;
    const i=DB.codigos.findIndex(x=>x.id===data.id);if(i>=0)DB.codigos[i]=data;else DB.codigos.push(data);
    q("#dlgCodigo").close();aviso(`${codEditando?"Se actualizó":"Se registró"} el código ${codigo} de ${nombreEmp(ruc)}`);
    trasCambioCodigos();
  }catch(err){const a=q("#fcAviso");a.hidden=false;a.textContent=mensajeError(err)}
  finally{btn.disabled=false}
}
function trasCambioCodigos(){if(ENGINE)ENGINE.codigosCambiaron();renderCodigos();renderEmpresas();renderPanel()}
async function cambiarEstadoCodigo(id,forzar){
  const c=DB.codigos.find(x=>x.id===id);if(!c)return;
  const activo=forzar===undefined?!c.activo:forzar;
  const {data,error}=await sb.from("codigos_plame").update({activo}).eq("id",id).select().single();
  if(error){aviso(mensajeError(error));return}
  DB.codigos[DB.codigos.indexOf(c)]=data;
  aviso(`Código ${data.codigo} ${data.activo?"activado":"desactivado"} en ${nombreEmp(data.ruc)}`);trasCambioCodigos();
}
async function eliminarCodigo(id){
  const c=DB.codigos.find(x=>x.id===id);if(!c)return;
  const usos=usosHistorial(c.ruc,c.tipo,c.codigo);
  if(usos.length){
    const des=await confirmar("No se puede eliminar",`El código ${c.codigo} de ${nombreEmp(c.ruc)} aparece en ${usos.length} exportación(es) del historial (${usos.slice(0,4).map(x=>perLabel(x.periodo)).join(", ")}${usos.length>4?"…":""}). Para no alterar esos registros no se elimina. ${c.activo?"Puedes desactivarlo: dejará de usarse en las nuevas exportaciones y seguirá visible para consulta.":"Ya está desactivado."}`,c.activo?"Desactivar código":"Entendido");
    if(des&&c.activo)await cambiarEstadoCodigo(id,false);
    return;
  }
  const refs=ENGINE.usoCodigo(c.ruc,c.tipo,c.codigo);
  const ok=await confirmar("Eliminar código",`Se eliminará el código ${c.codigo} «${c.descripcion}» de ${nombreEmp(c.ruc)}. No aparece en el historial.${refs.length?` Atención: todavía se usa en ${refs.join(" y en ")}; esos valores se mantienen, pero ya no tendrán esta descripción.`:""} Las demás empresas no se ven afectadas. Esta acción no se puede deshacer.`,"Eliminar código");
  if(!ok)return;
  const {error}=await sb.from("codigos_plame").delete().eq("id",id);
  if(error){aviso(mensajeError(error));return}
  DB.codigos.splice(DB.codigos.indexOf(c),1);aviso(`Se eliminó el código ${c.codigo}`);trasCambioCodigos();
}
function verCodigos(ruc){irA("codigos");q("#codEmpresa").value=ruc||"";renderCodigos()}
/* Sugerencias de códigos en los campos del exportador (catálogo base + propios de la empresa) */
function actualizarListas(ruc){
  if(!ENGINE)return;const cat=ENGINE.catalogoBase();
  const arma=(tipo)=>{const m=new Map(cat[tipo].map(([c,d])=>[c,d]));for(const c of DB.codigos)if(c.ruc===ruc&&c.tipo===tipo&&c.activo)m.set(c.codigo,`${c.descripcion} (propio)`);
    return [...m].sort((a,b)=>a[0].localeCompare(b[0])).map(([c,d])=>`<option value="${c}" label="${c} · ${escH(d)}">`).join("")};
  q("#dl-conceptos").innerHTML=arma("concepto");q("#dl-snl").innerHTML=arma("snl");
}
/* Lo que cambia en la pantalla al elegir una empresa en el exportador */
function alCambiarEmpresa(e){
  const sec=q("#sec-exportar"),dot=q("#empColor"),link=q("#empCodigos");
  if(!e){sec.style.removeProperty("--emp-color");dot.hidden=true;link.innerHTML="";actualizarListas(null);return}
  const c=colorDe(e);sec.style.setProperty("--emp-color",c);dot.hidden=false;dot.style.setProperty("--c",c);
  const n=codigosDe(e.ruc).filter(x=>x.activo).length;
  link.innerHTML=DB.v2?`<button class="linkbtn" data-ver-codigos="${e.ruc}">${n?`${n} código(s) PDT PLAME propio(s)`:"Agregar códigos PDT PLAME propios"}</button>`:"";
  actualizarListas(e.ruc);
}


/* ---------- 8c. Validación de comprobantes con SUNAT ----------
   Lee el registro de ventas y de compras de la liquidación (o una exportación del SIRE),
   valida cada comprobante con la función segura «validar-cpe» (que consulta la API oficial
   de SUNAT) y guarda el resultado en la tabla validaciones_cpe. */
const CP_TXT={"0":"NO EXISTE","1":"ACEPTADO","2":"ANULADO","3":"AUTORIZADO","4":"NO AUTORIZADO"};
const RUC_TXT={"00":"ACTIVO","01":"BAJA PROVISIONAL","02":"BAJA PROV. POR OFICIO","03":"SUSPENSIÓN TEMPORAL","10":"BAJA DEFINITIVA","11":"BAJA DE OFICIO","22":"INHABILITADO-VENT.UNICA"};
const DOM_TXT={"00":"HABIDO","09":"PENDIENTE","11":"POR VERIFICAR","12":"NO HABIDO","20":"NO HALLADO"};
const TIPO_CP={"01":"Factura","02":"Recibo por honorarios","03":"Boleta de venta","04":"Liquidación de compra","07":"Nota de crédito","08":"Nota de débito","12":"Ticket o cinta de máquina registradora","14":"Recibo de servicios públicos","50":"DUA","91":"Comprobante de no domiciliado","R1":"Recibo por honorarios","R7":"Nota de crédito de recibos"};
const RES_CHIP={valido:["ok","Válido"],observado:["bad","Observado"],error:["warn","Error"],no_validable:["muted","No validable"],pendiente:["info","Pendiente"]};
const LOTE_SUNAT=25;
const VAL={diag:"",wb:null,archivo:"",archivos:{},ruc:"",periodo:"",libros:{ventas:[],compras:[]},hojas:{},tab:"ventas",corriendo:false,cancelar:false,conexion:null,txtBloques:[],txtResultado:""};
const nrm=s=>String(s??"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase().replace(/\s+/g," ").trim();
const fechaTxt=v=>{
  if(v instanceof Date&&!isNaN(v)){const d=new Date(v.getTime()+12*3600e3);return `${p2(d.getDate())}/${p2(d.getMonth()+1)}/${d.getFullYear()}`}
  if(typeof v==="number"&&v>20000&&v<80000){const d=XLSX.SSF.parse_date_code(v);return `${p2(d.d)}/${p2(d.m)}/${d.y}`}
  const s=String(v??"").trim();let m=s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);if(m)return `${p2(m[1])}/${p2(m[2])}/${m[3]}`;
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1]}`:"";
};
const numVal=v=>{if(typeof v==="number")return isFinite(v)?v:0;const n=parseFloat(String(v??"").replace(/,/g,"").trim());return isFinite(n)?n:0};

/* Lee un registro de ventas o compras: formato de la liquidación, CONCAR (Formato 14.1 / 8.1)
   o exportación del SIRE. Los títulos pueden ocupar varias filas y celdas combinadas. */
function leerRegistro(ws,libro){
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  const lleno=v=>v!=null&&String(v).trim()!=="";
  const esCodigo=v=>(typeof v==="string"&&/^(0[1-9]|[1-9]\d|R[17])$/.test(v.trim()))||(typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=99);
  /* 1. primera fila de datos: tiene fecha, un código de tipo y varias celdas llenas */
  let d0=-1;
  for(let i=0;i<Math.min(aoa.length,80);i++){const r=aoa[i]||[];if(r.filter(lleno).length>=5&&r.some(v=>fechaTxt(v))&&r.some(esCodigo)){d0=i;break}}
  if(d0<0)return null;
  /* 2. filas de títulos: hasta 6 filas arriba, se detiene en dos filas vacías seguidas */
  let h0=d0,vacias=0;
  for(let i=d0-1;i>=Math.max(0,d0-6);i--){if(!(aoa[i]||[]).some(lleno)){if(++vacias>=2)break}else{vacias=0;h0=i}}
  const merges=ws["!merges"]||[];
  const celda=(r,c)=>{const v=(aoa[r]||[])[c];if(lleno(v))return v;const mg=merges.find(m=>r>=m.s.r&&r<=m.e.r&&c>=m.s.c&&c<=m.e.c);return mg?(aoa[mg.s.r]||[])[mg.s.c]:null};
  const ncol=Math.max(...aoa.slice(h0,d0+1).map(r=>(r||[]).length),0);
  const L=[];for(let c=0;c<ncol;c++){const partes=[];for(let r=h0;r<d0;r++){const t=nrm(celda(r,c));if(t&&partes[partes.length-1]!==t)partes.push(t)}L.push(partes.join(" ").replace(/\s+/g," "))}
  const excl=/REFERENCIA|MODIFICA|DETRACCION|CONSTANCIA|ORIGINAL|VMTO|VENCIMIENTO/;
  const buscar=(fn,desde=0)=>{for(let c=desde;c<ncol;c++)if(L[c]&&fn(L[c]))return c;return -1};
  const col={};
  col.fecha=buscar(t=>/FECHA (DE )?EMISION/.test(t)&&!excl.test(t));
  col.tipo=buscar(t=>!excl.test(t)&&!/IDENTIDAD|CAMBIO/.test(t)&&(/COMPROBANTE/.test(t)&&/\bTIPO$/.test(t)||/TIPO (DE )?(CP|COMPROBANTE)/.test(t)));
  col.serie=buscar(t=>/\bSERIE\b/.test(t)&&!excl.test(t)&&!/IDENTIDAD/.test(t));
  col.numero=buscar(t=>/\b(NUMERO|NRO\.?|N°)/.test(t)&&!excl.test(t)&&!/IDENTIDAD|DUA|DSI|CORRELATIVO|SERIE|\bCUO\b|\bCAR\b|FINAL/.test(t),col.serie>=0?col.serie+1:0);
  col.doc=buscar(t=>/IDENTIDAD/.test(t)&&/NUMERO|NRO/.test(t)||/^RUC (DEL )?(PROVEEDOR|CLIENTE)$/.test(t));
  col.docTipo=buscar(t=>/IDENTIDAD/.test(t)&&/\bTIPO$/.test(t));
  col.nombre=buscar(t=>/RAZON SOCIAL/.test(t));
  col.total=-1;for(let c=0;c<ncol;c++)if(/(IMPORTE TOTAL|TOTAL CP)$/.test(L[c])&&!excl.test(L[c]))col.total=c;
  col.tc=buscar(t=>/TIPO (DE )?CAMBIO/.test(t));
  col.corr=buscar(t=>/CORRELATIVO|CODIGO UNICO|\bCUO\b|\bCAR\b/.test(t));
  /* IGV: el de operaciones gravadas da crédito fiscal; el de «operaciones no gravadas» va al costo */
  col.igvs=[];for(let c=0;c<ncol;c++){const t=L[c]||"";if(/(^|\s)(IGV|I\.G\.V\.?)(\s|$|\/)/.test(t)&&!/BASE|DESCUENTO|REFERENCIA|SIN DERECHO/.test(t))col.igvs.push({c,cred:!/OPERACIONES NO GRAVADAS/.test(t)})}
  col.fref=buscar(t=>/REFERENCIA/.test(t)&&/FECHA/.test(t));col.nref=buscar(t=>/REFERENCIA/.test(t)&&/NUMERO|NRO/.test(t));col.sref=buscar(t=>/REFERENCIA/.test(t)&&/SERIE/.test(t));
  const faltan=["fecha","tipo","serie","numero","total"].filter(k=>col[k]<0);
  if(faltan.length)return {error:`no encontré las columnas: ${faltan.join(", ")}`,filas:[],L,h0,d0};
  const filas=[];
  for(let i=d0;i<aoa.length;i++){
    const r=aoa[i]||[];const tv=r[col.tipo];if(!esCodigo(tv))continue;
    const tipoRaw=String(tv).trim();
    const serie=String(r[col.serie]??"").trim().toUpperCase(),numero=String(r[col.numero]??"").trim().replace(/\.0+$/,"");
    if(!serie||!numero||!/\d/.test(numero))continue;
    const tipo=/^R/.test(tipoRaw)?tipoRaw:tipoRaw.padStart(2,"0");
    const docRaw=col.doc>=0?String(r[col.doc]??"").replace(/\.0+$/,"").trim():"";
    filas.push({fila:i+1,corr:col.corr>=0?String(r[col.corr]??"").trim():"",fecha:fechaTxt(r[col.fecha]),tipo,serie,numero:numero.replace(/^0+(?=\d)/,""),numeroOrig:numero,
      docOrig:docRaw,docTipo:col.docTipo>=0?String(r[col.docTipo]??"").trim():"",
      igv:Math.round(col.igvs.filter(x=>x.cred||libro==="ventas").reduce((t,x)=>t+Math.abs(numVal(r[x.c])),0)*100)/100,
      fref:col.fref>=0?fechaTxt(r[col.fref]):"",nref:col.nref>=0?`${col.sref>=0?String(r[col.sref]??"").trim()+"-":""}${String(r[col.nref]??"").trim()}`.replace(/^-|-$/g,""):"",
      doc:col.doc>=0?String(r[col.doc]??"").replace(/\.0+$/,"").replace(/\D/g,""):"",nombre:col.nombre>=0?String(r[col.nombre]??"").replace(/\s+/g," ").trim():"",
      total:Math.round(numVal(r[col.total])*100)/100,tc:col.tc>=0?numVal(r[col.tc]):0,libro});
  }
  return {filas,col,L,h0,d0};
}
/* Qué libro es una hoja: por su nombre o por su título (CONCAR: «Formato 14.1 - Registro de Ventas», «Formato 8.1 - Registro de Compras») */
function libroDeHoja(wb,n,fname,unica){
  const nn=nrm(n);
  if(/VALID/.test(nn))return null;
  if(/VENTA/.test(nn))return "ventas";
  if(/COMPRA/.test(nn))return "compras";
  if(/PLANILLA|\bRH\b|RXH|HONORARIO|RESUMEN|FLUJO|FRACCION|CALCULO|CONTEO/.test(nn))return null;
  const top=nrm(XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:"",range:0}).slice(0,6).flat().join(" "));
  if(/REGISTRO DE VENTAS|FORMATO 14\.\d|VENTAS E INGRESOS/.test(top))return "ventas";
  if(/REGISTRO DE COMPRAS|FORMATO 8\.\d/.test(top))return "compras";
  if(unica){const f=nrm(fname);if(/VENTA/.test(f))return "ventas";if(/COMPRA/.test(f))return "compras"}
  return null;
}
function leerRegistros(wb,fname){
  const res={ventas:[],compras:[]},hojas={},meta=(wb.Workbook&&wb.Workbook.Sheets)||[];
  const visibles=wb.SheetNames.filter(n=>{const m=meta.find(x=>x.name===n);return !(m&&m.Hidden)});
  for(const n of visibles){
    const libro=libroDeHoja(wb,n,fname||"",visibles.length===1);
    if(!libro||res[libro].length)continue;
    const r=leerRegistro(wb.Sheets[n],libro);
    if(r&&r.filas.length){res[libro]=r.filas;hojas[libro]=n.trim()}
    else if(r&&r.error&&!hojas[libro])hojas[libro]=`${n.trim()} (${r.error})`;
  }
  return {res,hojas};
}
/* RUC del encabezado (CONCAR: «RUC: 20608947559») para reconocer la empresa */
function rucEncabezado(wb){
  for(const n of wb.SheetNames.slice(0,6)){const t=nrm(XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:""}).slice(0,8).flat().join(" "));const m=t.match(/RUC\W{0,4}((?:10|15|17|20)\d{9})\b/);if(m)return m[1]}
  return null;
}
/* Datos que se envían a SUNAT por cada comprobante */
function paraSunat(f){
  const emisor=f.libro==="ventas"?VAL.ruc:f.doc;
  const codComp=f.tipo==="02"?"R1":f.tipo;
  const clave=`${f.libro}|${emisor}|${codComp}|${f.serie}|${f.numero}`;
  let motivo="";
  if(!/^(01|03|04|07|08|R1|R7)$/.test(codComp))motivo=`${TIPO_CP[f.tipo]||"Tipo "+f.tipo}: SUNAT no lo valida en esta consulta`;
  else if(!/^\d{11}$/.test(emisor))motivo=f.libro==="compras"?"El proveedor no tiene RUC de 11 dígitos":"Elige la empresa para validar sus ventas";
  else if(!fechaTxt(f.fecha))motivo="Falta la fecha de emisión";
  const electronico=/^[A-Z]/.test(f.serie);
  let monto=Math.abs(f.total);if(f.tc>1.2)monto=monto/f.tc;
  const req={id:clave,numRuc:emisor,codComp,numeroSerie:f.serie.slice(0,4),numero:f.numero,fechaEmision:f.fecha};
  if(electronico)req.monto=monto.toFixed(2);   /* el monto solo es obligatorio en comprobantes electrónicos */
  return {clave,emisor,codComp,motivo,req,convertido:f.tc>1.2};
}
function clasificar(x){
  if(!x.ok)return {resultado:"error",detalle:x.error||"Error en la consulta"};
  const prob=[];
  if(!["1","3"].includes(String(x.estadoCp)))prob.push(`Comprobante ${CP_TXT[x.estadoCp]||x.estadoCp}`);
  if(x.estadoRuc!=="00")prob.push(`Contribuyente ${RUC_TXT[x.estadoRuc]||x.estadoRuc||"sin estado"}`);
  if(x.condDomiRuc!=="00")prob.push(`Domicilio ${DOM_TXT[x.condDomiRuc]||x.condDomiRuc||"sin condición"}`);
  return {resultado:prob.length?"observado":"valido",detalle:prob.join(" · ")};
}
const resultadoDe=f=>{const p=paraSunat(f);if(p.motivo)return {resultado:"no_validable",detalle:p.motivo};const g0=DB.validaciones.get(p.clave),g=cpeVigenteEn(g0,f,VAL.libros[f.libro],x=>x);return g||{resultado:"pendiente",detalle:"",cambio:!!g0}};

/* Cargar una liquidación o un registro de CONCAR en esta sección (desde aquí o desde «Liquidación y PLAME»).
   Si es la misma empresa y periodo, se combinan: por ejemplo, primero el registro de ventas y luego el de compras. */
function cargarLibroValidacion(wb,archivo,emp,per){
  const {res,hojas}=leerRegistros(wb,archivo);
  const n=res.ventas.length+res.compras.length;
  if(!n)return 0;
  const rucNuevo=(emp&&emp.ruc)||rucEncabezado(wb)||VAL.ruc;
  const perNuevo=per?`${per.y}${p2(per.m)}`:VAL.periodo;
  const combinar=rucNuevo===VAL.ruc&&perNuevo===VAL.periodo;
  if(!combinar){VAL.libros={ventas:[],compras:[]};VAL.hojas={};VAL.archivos={}}
  VAL.archivos=VAL.archivos||{};
  for(const l of ["ventas","compras"])if(res[l].length){VAL.libros[l]=res[l];VAL.hojas[l]=hojas[l];VAL.archivos[l]=archivo}
  VAL.wb=wb;VAL.archivo=archivo;VAL.ruc=rucNuevo||"";
  VAL.periodo=perNuevo||(()=>{const d=new Date();d.setMonth(d.getMonth()-1);return `${d.getFullYear()}${p2(d.getMonth()+1)}`})();
  if(VAL.tab!=="txt")VAL.tab="ventas";
  const nv=VAL.libros.ventas.length,nc=VAL.libros.compras.length;
  /* las compras van a «Validación de Compras» (salvo que ya se haya cargado allí otro registro) */
  const e0=DB.empresas.find(x=>x.ruc===VAL.ruc);
  const comprasAqui=res.compras.length?rcUsarLiquidacion(res.compras,{archivo,hoja:hojas.compras,ruc:VAL.ruc,periodo:VAL.periodo,razon:e0?e0.nombre:""}):false;
  const av=q("#cpeAviso");if(av){av.hidden=false;av.innerHTML=`Comprobantes listos para validar: <b>${nv}</b> de venta${nv?` <button class="linkbtn" data-go="sunat">Ir a «Validación de Ventas» →</button>`:""} y <b>${nc}</b> de compra${nc?` <button class="linkbtn" data-go="compras">Ir a «Validación de Compras» →</button>`:""}`}
  cargarResultadosGuardados().then(()=>{renderSunat();renderNotas();if(VAL.libros.ventas.length&&contarSunat("ventas").valido)marcarVentasValidadas()});
  renderSunat();renderNotas();
  if(VAL.ruc&&DB.empresas.some(e=>e.ruc===VAL.ruc)){ctxDesde({ruc:VAL.ruc,periodo:VAL.periodo},"archivo");marcarPaso(VAL.ruc,VAL.periodo,1,"listo",`Registros ${archivo}`)}
  return n;
}
async function cargarArchivoSunat(files){
  const lista=[...(files||[])];if(!lista.length)return;
  const msgs=[];
  for(const file of lista){
    try{
      const wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true});
      const d=ENGINE.detectar(wb,file.name);
      let emp=d.empresa;const ruc=rucEncabezado(wb);
      if(ruc&&(!emp||emp.ruc!==ruc)){const e=DB.empresas.find(x=>x.ruc===ruc);if(e)emp=e}
      const n=cargarLibroValidacion(wb,file.name,emp,d.periodo);
      if(!n){msgs.push(`${file.name}: no encontré un registro de ventas o compras con comprobantes`);continue}
      const {res}=leerRegistros(wb,file.name);
      msgs.push(`${file.name}: ${res.ventas.length?res.ventas.length+" venta(s)":""}${res.ventas.length&&res.compras.length?" y ":""}${res.compras.length?res.compras.length+" compra(s) (en «Validación de Compras»)":""}`);
    }catch(err){msgs.push(`${file.name}: no se pudo leer (¿es un Excel .xlsx?)`)}
  }
  aviso(msgs.join(" · "));
}
async function cargarResultadosGuardados(){
  if(!DB.v3||!VAL.ruc)return;
  const emisores=[...new Set([VAL.ruc,...VAL.libros.compras.map(f=>f.doc).filter(d=>/^\d{11}$/.test(d))])];
  try{
    for(let i=0;i<emisores.length;i+=80){
      const {data,error}=await sb.from("validaciones_cpe").select("*").eq("ruc_empresa",VAL.ruc).in("ruc_emisor",emisores.slice(i,i+80));
      if(error)throw error;
      for(const x of data)DB.validaciones.set(`${x.libro}|${x.ruc_emisor}|${x.cod_comp}|${x.serie}|${x.numero}`,cpeDeFila(x));
    }
  }catch(err){aviso("No se pudieron leer las validaciones guardadas: "+mensajeError(err))}
}
async function guardarResultados(filas){
  if(!DB.v3||!filas.length)return;
  const {error}=await sb.from("validaciones_cpe").upsert(filas,{onConflict:"ruc_empresa,libro,ruc_emisor,cod_comp,serie,numero"});
  if(error)aviso("Los resultados se muestran, pero no se pudieron guardar: "+mensajeError(error));
}
async function llamarSunat(body){
  const {data,error}=await sb.functions.invoke("validar-cpe",{body});
  if(!error)return data;
  let det=null;const st=error.context&&error.context.status;
  try{if(error.context&&typeof error.context.json==="function")det=await error.context.json()}catch(e){}
  if(st===404||/not found/i.test((det&&(det.message||det.error))||""))throw new Error("La función «validar-cpe» todavía no está instalada en Supabase. Sigue el paso «Conectar con SUNAT» de la guía del cuaderno.");
  if(det&&det.error)throw new Error(det.error);
  if(st===401)throw new Error("Tu sesión venció. Vuelve a iniciar sesión.");
  if(/FetchError|Failed to send/i.test(error.name+" "+error.message))throw new Error("No se pudo conectar con la función de validación. Revisa tu internet o que la función esté desplegada en Supabase.");
  throw new Error(error.message||"Error al consultar SUNAT");
}
async function probarConexion(){
  const b=q("#sunatProbar");b.disabled=true;b.textContent="Probando…";
  try{const r=await llamarSunat({accion:"estado"});VAL.conexion=r;aviso(r.mensaje)}
  catch(err){VAL.conexion={configurado:false,mensaje:err.message};aviso(err.message)}
  finally{b.disabled=false;b.textContent="Probar conexión";renderSunat()}
}
async function validarComprobantes(todos,soloFilas){
  if(VAL.corriendo)return;
  const lista=(soloFilas||VAL.libros[VAL.tab]).filter(f=>{const p=paraSunat(f);if(p.motivo)return false;if(todos)return true;const g=cpeVigenteEn(DB.validaciones.get(p.clave),f,VAL.libros[VAL.tab],x=>x);return !g||g.resultado==="error"||cpeReintentar(g)});
  const vistos=new Set();const unicos=lista.filter(f=>{const k=paraSunat(f).clave;if(vistos.has(k))return false;vistos.add(k);return true});
  const noVal=(soloFilas||VAL.libros[VAL.tab]).filter(f=>paraSunat(f).motivo);
  if(noVal.length&&DB.v3)guardarResultados(noVal.map(f=>filaGuardar(f,{resultado:"no_validable",detalle:paraSunat(f).motivo})));
  if(!unicos.length){aviso(todos?"No hay comprobantes que SUNAT pueda validar en este registro.":"No hay comprobantes pendientes: usa «Volver a validar todo» para consultarlos de nuevo.");return}
  if(todos&&!soloFilas&&unicos.length>20&&!await confirmar("Volver a validar",`Se consultarán ${unicos.length} comprobantes en SUNAT otra vez. Puede tardar unos minutos.`,"Validar"))return;
  VAL.corriendo=true;VAL.cancelar=false;let hechos=0,errores=0;renderSunat();
  try{
    for(let i=0;i<unicos.length&&!VAL.cancelar;i+=LOTE_SUNAT){
      const lote=unicos.slice(i,i+LOTE_SUNAT);
      const r=await llamarSunat({comprobantes:lote.map(f=>paraSunat(f).req)});
      const guardar=[];
      for(const x of r.resultados||[]){
        const f=lote.find(z=>paraSunat(z).clave===x.id);if(!f)continue;
        const v=cpeNuevo(x,f,r.consultadoEn||new Date().toISOString());if(v.resultado==="error")errores++;
        DB.validaciones.set(x.id,v);guardar.push(filaGuardar(f,v));
      }
      await guardarResultados(guardar);
      hechos+=lote.length;VAL.progreso=`${hechos} de ${unicos.length}`;renderSunat();
    }
    if(!VAL.cancelar){const nP=await pistasDe(unicos,{emp:VAL.ruc,per:VAL.periodo,guardar:true,progreso:(h,t)=>{VAL.progreso=`buscando la causa ${h} de ${t}`;renderSunat()}});if(nP)setTimeout(()=>aviso(`Se encontró la causa de ${nP} comprobante(s) que SUNAT no encontraba: revisa «SUNAT lo encuentra con otro dato».`),3400)}
    {const cc=contarSunat(VAL.tab);aviso(VAL.cancelar?`Validación detenida: ${hechos} de ${unicos.length} consultados.`:`Validación terminada: ${hechos} comprobante(s) consultados${errores?`, ${errores} con error (puedes reintentarlos)`:""}.${cc.observado+cc.error+cc.no_validable?" Revisa el recuadro «Alertas» para ver por qué.":""}`)}
  }catch(err){aviso(err.message);VAL.conexion={configurado:false,mensaje:err.message}}
  finally{VAL.corriendo=false;VAL.progreso="";renderSunat();if(VAL.tab==="ventas")marcarVentasValidadas()}
}
function filaGuardar(f,v,emp=VAL.ruc,per=VAL.periodo){
  const p=paraSunat(f);
  return {ruc_empresa:emp,periodo:per,libro:f.libro,ruc_emisor:p.emisor||"",cod_comp:p.codComp,serie:f.serie,numero:f.numero,fecha_emision:f.fecha,
    monto:Math.abs(f.total),razon_social:f.nombre.slice(0,200),estado_cp:v.estadoCp??null,estado_ruc:v.estadoRuc??null,cond_domicilio:v.condDomiRuc??null,
    observaciones:obsGuardar(v),resultado:v.resultado,detalle:(v.detalle||"").slice(0,500),validado_en:v.validadoEn||new Date().toISOString()};
}
function contarSunat(libro){const c={total:0,valido:0,observado:0,error:0,no_validable:0,pendiente:0,noexiste:0};for(const f of VAL.libros[libro]){c.total++;const r=resultadoDe(f);c[r.resultado]++;if(cpeReintentar(r))c.noexiste++}return c}
function renderSunat(){
  if(!DB.user)return;
  const se=q("#sunatEmpresa");const va=VAL.ruc;
  se.innerHTML=`<option value="">Elige la empresa</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)} · ${e.ruc}</option>`).join("");se.value=va;
  const e=DB.empresas.find(x=>x.ruc===VAL.ruc);
  q("#sunatTitulo").innerHTML=e?`${marca(e)} ${escH(e.nombre)}`:"Validación de ventas";
  if(VAL.tab!=="txt")VAL.tab="ventas";
  q("#sunatPeriodo").value=VAL.periodo?`${VAL.periodo.slice(0,4)}-${VAL.periodo.slice(4)}`:"";
  const ar=VAL.archivos||{};q("#sunatArchivo").textContent=ar.ventas||ar.compras?[ar.ventas&&`Ventas: ${ar.ventas}`,ar.compras&&`Compras: ${ar.compras} (en «Validación de Compras»)`].filter(Boolean).join(" · "):"Arrastra aquí la liquidación o el Registro de Ventas de CONCAR (.xlsx); las compras pasan solas a «Validación de Compras»";
  q("#sunatV3").hidden=DB.v3;
  const cx=VAL.conexion;const ce=q("#sunatConexion");
  ce.className="chip "+(cx==null?"muted":cx.configurado?"ok":"bad");ce.textContent=cx==null?"Conexión sin probar":cx.configurado?"SUNAT conectado":"SUNAT sin conectar";ce.title=cx?cx.mensaje:"";
  const cm=q("#sunatConexionMsg");cm.hidden=!(cx&&!cx.configurado&&cx.mensaje);if(!cm.hidden)cm.innerHTML=`<b>No se pudo conectar con SUNAT.</b> ${escH(cx.mensaje)}`;
  const hay=VAL.libros.ventas.length+VAL.libros.compras.length;
  q("#sunatVacio").hidden=!!hay;q("#sunatTrabajo").hidden=!hay;
  q("#sunatHojas").textContent=hay?`Hojas leídas: ${VAL.hojas.ventas||"sin registro de ventas"}${VAL.hojas.compras?` · compras: ${VAL.hojas.compras}`:""}`:"";
  if(!hay)return;
  const vTxt=VAL.tab==="txt";q("#sunatVistaLibro").hidden=vTxt;q("#sunatVistaTxt").hidden=!vTxt;
  if(vTxt){qa("#sunatTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.libro==="txt")));
    q("#cTabVentas").textContent=VAL.libros.ventas.length;renderTxt();return}
  const cv=contarSunat("ventas"),c=cv;
  q("#cTabVentas").textContent=cv.total;q("#cTabVentas").className="count"+(cv.observado||cv.error?" warn":"");
  qa("#sunatTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.libro===VAL.tab)));
  const kpi=(t,v,s,cl)=>`<div><div class="eyebrow">${t}</div><div class="v"${cl?` style="color:var(--${cl})"`:""}>${v}</div><div class="s">${s}</div></div>`;
  q("#sunatKpis").innerHTML=kpi("Comprobantes",c.total,VAL.tab==="ventas"?"emitidos por la empresa":"recibidos de proveedores")
    +kpi("Válidos, activos y habidos",c.valido,c.total?Math.round(c.valido/c.total*100)+"% del registro":"—","ok")
    +kpi("Observados",c.observado,"anulados, no existen, de baja o no habidos",c.observado?"bad":"")
    +kpi("Pendientes / con error",c.pendiente+c.error,c.error?`${c.error} con error de consulta`:"sin consultar todavía",c.error?"warn":"")
    +kpi("No validables",c.no_validable,"tickets, servicios públicos o sin RUC");
  renderAlertasSunat(VAL.tab);
  q("#sunatValidar").disabled=VAL.corriendo||!(c.pendiente+c.error+c.noexiste);q("#sunatTodo").disabled=VAL.corriendo;
  q("#sunatValidar").textContent=VAL.corriendo?`Validando… ${VAL.progreso||""}`:`Validar con SUNAT (${c.pendiente+c.error+c.noexiste})`;
  q("#sunatConteoBox").innerHTML=htmlConteo(conteoVentas(),"data-diag",VAL.diag);
  q("#sunatCancelar").hidden=!VAL.corriendo;
  const fil=q("#sunatFiltro").value,t=q("#sunatBuscar").value.trim().toUpperCase();
  const filas=VAL.libros[VAL.tab].map(f=>({f,r:resultadoDe(f),p:paraSunat(f)})).filter(({f,r})=>(!fil||r.resultado===fil||(fil==="pendiente"&&r.resultado==="error")||(fil==="formato"&&fmtV(f).length>0))&&(!t||`${f.serie}-${f.numero} ${f.doc} ${f.nombre}`.toUpperCase().includes(t))&&(!VAL.diag||cumpleDiagV(f,r,VAL.diag)));
  const est=(cod,tabla,okv)=>cod==null||cod===""?'<span class="note">—</span>':`<span class="chip ${String(cod)===okv||(okv==="1"&&String(cod)==="3")?"ok":"bad"}">${escH(tabla[cod]||cod)}</span>`;
  q("#sunatCabeceraDoc").textContent=VAL.tab==="ventas"?"Cliente":"Proveedor";
  VAL.vista=filas;
  const mini=(cod,tabla,okv,etq)=>cod==null||cod===""?`<span class="mini muted" title="${etq}: sin consultar">—</span>`:`<span class="mini ${String(cod)===okv||(okv==="1"&&String(cod)==="3")?"ok":"bad"}" title="${etq}">${escH(tabla[cod]||cod)}</span>`;
  q("#sunatTabla").innerHTML=filas.length?filas.map(({f,r,p},i)=>{const [cl,tx]=RES_CHIP[r.resultado];const dg=r.resultado!=="valido"&&r.resultado!=="pendiente"?diagnosticos(r):[];return `<tr class="cpe-fila${r.resultado==="observado"?" flag":""}${fmtV(f).length?" rc-fmt":""}" tabindex="0" data-cpe="${i}">
    <td class="sticky-c"><b class="mono">${escH(f.serie)}-${escH(f.numero)}</b><div class="note"><span title="${escH(TIPO_CP[f.tipo]||"")}">${escH(f.tipo)}</span> · ${escH(f.corr||"fila "+f.fila)}</div></td>
    <td class="mono">${escH(f.fecha)}</td>
    <td class="cpe-nombre${fmtV(f).some(x=>x.g==="doc")?" fmt-"+(fmtV(f).some(x=>x.g==="doc"&&x.nivel==="bad")?"bad":"warn"):""}"><span class="ell" title="${escH(f.nombre)}">${escH(f.nombre)}</span><div class="note mono">${escH(f.docOrig||f.doc)}</div></td>
    <td class="num">${money(f.total)}${p.convertido?`<div class="note">T.C. ${f.tc}</div>`:""}</td>
    <td class="cpe-sunat">${mini(r.estadoCp,CP_TXT,"1","Estado del comprobante")} ${mini(r.estadoRuc,RUC_TXT,"00","Estado del contribuyente")} ${mini(r.condDomiRuc,DOM_TXT,"00","Condición del domicilio")}</td>
    <td class="cpe-res"><span class="chip ${cl}">${tx}</span>${dg.map(k=>`<div class="diag-t" title="${escH(DIAG_INFO[k].porque)}">${escH(DIAG_INFO[k].titulo)}</div>`).join("")}${r.pista?`<div class="fmt-t fmt-bad pista-t">${escH(r.pista)}</div>`:""}${fmtV(f).map(x=>`<div class="fmt-t fmt-${x.nivel}">${escH(x.msg)}</div>`).join("")}</td>
    <td><button class="linkbtn" type="button" data-cpe="${i}">Ver</button></td></tr>`}).join(""):`<tr class="empty-row"><td colspan="7">${VAL.libros[VAL.tab].length?"Ningún comprobante coincide con el filtro.":`No se encontró el registro de ventas en este archivo.${VAL.libros.compras.length?` Sus ${VAL.libros.compras.length} compra(s) están en <button class="linkbtn" data-go="compras">Validación de Compras</button>.`:""}`}</td></tr>`;
}
/* Excel de la validación con el formato «EMPRESA - VALIDACION DE COMPROBANTES - MES»: franja y cabecera con el color de la empresa, tabla con bordes */
const libroFilas=l=>l==="ventas"?VAL.libros.ventas:comprasPara(VAL.ruc,VAL.periodo);
async function excelValidacion(){
  const libros=["ventas","compras"].filter(l=>libroFilas(l).length);
  if(!libros.length){aviso("Primero carga una liquidación con ventas o compras");return}
  const e=DB.empresas.find(x=>x.ruc===VAL.ruc);const nombre=(e?e.nombre:VAL.ruc).toUpperCase();const mes=MES_MAYUS(VAL.periodo);
  const hojas=libros.map(l=>{
    const datos=libroFilas(l).map(f=>{const r=resultadoDe(f),p=paraSunat(f);
      const obs=r.resultado==="valido"?"":[...diagnosticos(r).map(k=>DIAG_INFO[k].titulo),r.pista,r.detalle,...(r.observaciones||[])].filter((x,i,a)=>x&&a.indexOf(x)===i).join(" · ");
      return {r,fm:l==="ventas"?fmtV(f).map(x=>x.msg).join(" · "):"",fila:[p.emisor||f.doc,f.tipo.replace(/^0(?=\d)/,""),f.serie,f.numero,f.fecha,f.total,CP_TXT[r.estadoCp]||"",RUC_TXT[r.estadoRuc]||"",DOM_TXT[r.condDomiRuc]||"",obs]}});
    const conObs=datos.some(d=>d.fila[9]),conFmt=datos.some(d=>d.fm);
    const cols=[{h:"RUC",w:14,tipo:"entero"},{h:"Tipo Comprobante",w:14,tipo:"entero"},{h:"Serie",w:9},{h:"Nro Comprobante",w:14,tipo:"entero"},{h:"Fecha Emisión",w:12,tipo:"fecha"},{h:"Importe Total",w:15,tipo:"importe"},
      {h:"Estado Comprobante",w:15},{h:"Estado Contribuyente",w:15},{h:"Condición Domicilio",w:14},...(conObs?[{h:"Observaciones",w:46,al:"left",wrap:true}]:[]),...(conFmt?[{h:"Registro mal digitado",w:46,al:"left",wrap:true}]:[])];
    return {nombre:l==="ventas"?"VENTAS":"COMPRAS",titulo:`${nombre} - VALIDACION DE ${l==="ventas"?"COMPROBANTES":"COMPRAS"} - ${mes}`,cols,
      filas:datos.map(d=>[...(conObs?d.fila:d.fila.slice(0,9)),...(conFmt?[d.fm]:[])]),
      color:(k,i)=>{const r=datos[k].r;if(conFmt&&i===(conObs?10:9))return datos[k].fm?XL.ambar:null;if(i>=6&&i<=8&&r.resultado==="observado"){const v=[r.estadoCp,r.estadoRuc,r.condDomiRuc][i-6];const ok=i===6?["1","3"].includes(String(v)):v==="00";return v!=null&&!ok?XL.rojo:null}
        if(i===9&&datos[k].fila[9])return r.resultado==="observado"?XL.rojo:XL.ambar;return null}};
  });
  if(libros.includes("ventas")){const c=conteoVentas();hojas.push({nombre:"RESUMEN",titulo:`${nombre} - RESUMEN DE VENTAS - ${mes}`,cols:[{h:"Concepto",w:46,al:"left",negrita:true},{h:"Cantidad",w:14,tipo:"numero"}],filas:filasConteo(c)})}
  await exportarFormato(`VALIDACION_SUNAT_${nombreArchivo(e?e.nombre:VAL.ruc)}_${VAL.periodo}.xlsx`,hojas,{color:e?colorDe(e):null,logo:await logoParaExcel(e)});
}
/* ---------- 8c-bis. Excel con formato: título y cabecera con el color de la empresa (naranja si no hay empresa) y tabla con bordes ----------
   Se usa ExcelJS (se descarga solo la primera vez que se exporta). Si no se puede cargar,
   se genera el mismo contenido sin colores con SheetJS, para que la descarga nunca falle. */
const XL={naranja:"FFF49D0F",blanco:"FFFFFFFF",negro:"FF000000",fuente:"Century Gothic",verde:"FFDFF0E2",rojo:"FFF8E1DE",ambar:"FFFBEFD9",gris:"FFF3F5F4"};
let _cargaExcelJS=null;
function cargarExcelJS(){
  if(window.ExcelJS)return Promise.resolve(window.ExcelJS);
  if(_cargaExcelJS)return _cargaExcelJS;
  _cargaExcelJS=new Promise((ok,ko)=>{
    const s=document.createElement("script");s.src="https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";s.async=true;
    const t=setTimeout(()=>{_cargaExcelJS=null;ko(new Error("tiempo agotado"))},20000);
    s.onload=()=>{clearTimeout(t);window.ExcelJS?ok(window.ExcelJS):(_cargaExcelJS=null,ko(new Error("ExcelJS no disponible")))};
    s.onerror=()=>{clearTimeout(t);_cargaExcelJS=null;ko(new Error("no se pudo descargar ExcelJS"))};
    document.head.appendChild(s);
  });
  return _cargaExcelJS;
}
const fechaUTC=t=>{const m=String(t||"").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?new Date(Date.UTC(+m[3],+m[2]-1,+m[1])):null};
const MES_MAYUS=p=>p&&p.length===6?MESES_UI[+p.slice(4)-1].toUpperCase():"";
const nombreArchivo=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^A-Z0-9]+/gi,"_").replace(/^_|_$/g,"");
/* hojas: [{nombre, titulo, subtitulo?, cols:[{h, w, tipo:"texto"|"entero"|"importe"|"fecha", al, wrap}], filas:[[...]], color?(fila,col)→argb}] */
/* color de la empresa para el título y la cabecera; el texto va en blanco o negro según el contraste */
function colorExcel(hex){
  if(!esColor(hex))return {fondo:XL.naranja,texto:XL.blanco};
  return {fondo:"FF"+hex.slice(1).toUpperCase(),texto:textoSobre(hex)==="#ffffff"?XL.blanco:"FF10201D"};
}
async function exportarFormato(archivo,hojas,opc={}){
  const CX=colorExcel(opc.color);
  let ExcelJS=null;
  try{ExcelJS=await cargarExcelJS()}catch(err){ExcelJS=null}
  if(!ExcelJS){exportarSinFormato(archivo,hojas);aviso("Se descargó el Excel sin colores: no se pudo cargar el generador con formato (revisa tu internet).");return}
  const wb=new ExcelJS.Workbook();wb.creator="INORDER - Equipo Contable";wb.created=new Date();
  for(const H of hojas){
    const n=H.cols.length,f=(o={})=>({name:XL.fuente,size:10,...o});
    const ws=wb.addWorksheet(H.nombre.slice(0,31),{views:[{state:"frozen",ySplit:H.subtitulo?4:3,showGridLines:false}],pageSetup:{orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0}});
    ws.columns=H.cols.map(c=>({width:c.w||14}));
    ws.mergeCells(1,1,1,n);const t=ws.getCell(1,1);
    t.value=H.titulo;t.font=f({size:12,bold:true,color:{argb:CX.texto}});t.fill={type:"pattern",pattern:"solid",fgColor:{argb:CX.fondo}};t.alignment={horizontal:"center",vertical:"middle",wrapText:true};ws.getRow(1).height=32;
    if(opc.logo){try{const id=wb.addImage({base64:opc.logo.data,extension:"png"});const hh=34,ww=Math.min(140,Math.round(hh*opc.logo.w/opc.logo.h));ws.addImage(id,{tl:{col:0.08,row:0.1},ext:{width:ww,height:hh}})}catch(e){}}
    let hr=3;
    if(H.subtitulo){ws.mergeCells(2,1,2,n);const s=ws.getCell(2,1);s.value=H.subtitulo;s.font=f({size:9,italic:true,color:{argb:"FF595959"}});s.alignment={horizontal:"center",wrapText:true};ws.getRow(2).height=18;ws.getRow(3).height=6;hr=4}
    else ws.getRow(2).height=10;
    const cab=ws.getRow(hr);
    H.cols.forEach((c,i)=>{const x=cab.getCell(i+1);x.value=c.h;x.font=f({bold:true,color:{argb:CX.texto}});x.fill={type:"pattern",pattern:"solid",fgColor:{argb:CX.fondo}};x.alignment={horizontal:"center",vertical:"middle",wrapText:true}});
    cab.height=36;
    H.filas.forEach((fila,k)=>{
      const r=ws.getRow(hr+1+k);
      H.cols.forEach((c,i)=>{
        const x=r.getCell(i+1),v=fila[i];
        if(c.tipo==="fecha"){const d=fechaUTC(v);x.value=d||(v||null);if(d)x.numFmt="d/m/yyyy"}
        else if(c.tipo==="importe"){x.value=v===""||v==null||isNaN(+v)?(v||null):+v;x.numFmt="#,##0.00"}
        else if(c.tipo==="entero"){const s=String(v??"");x.value=/^\d{1,15}$/.test(s)&&!/^0\d/.test(s)?Number(s):(s||null);if(typeof x.value==="number")x.numFmt="0"}
        else if(c.tipo==="numero"){x.value=v===""||v==null?null:+v}
        else x.value=v==null?"":String(v);
        x.font=f(c.negrita?{bold:true}:{});
        x.alignment={horizontal:c.al||(c.tipo==="importe"||c.tipo==="numero"?"right":"center"),vertical:"middle",wrapText:!!c.wrap};
        const col=H.color&&H.color(k,i);if(col)x.fill={type:"pattern",pattern:"solid",fgColor:{argb:col}};
      });
    });
    const r0=hr,r1=hr+Math.max(H.filas.length,0);
    for(let r=r0;r<=r1;r++)for(let c=1;c<=n;c++){const B=g=>({style:g?"medium":"thin",color:{argb:XL.negro}});ws.getCell(r,c).border={top:B(r===r0),bottom:B(r===r1),left:B(c===1),right:B(c===n)}}
    if(H.filas.length)ws.autoFilter={from:{row:hr,column:1},to:{row:r1,column:n}};
  }
  const buf=await wb.xlsx.writeBuffer();
  descargar(new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),archivo);
}
function exportarSinFormato(archivo,hojas){
  const wb=XLSX.utils.book_new();
  for(const H of hojas){
    const aoa=[[H.titulo]];if(H.subtitulo)aoa.push([H.subtitulo]);aoa.push([]);aoa.push(H.cols.map(c=>c.h));
    for(const fila of H.filas)aoa.push(H.cols.map((c,i)=>{const v=fila[i];if(c.tipo==="importe"||c.tipo==="numero")return v===""||v==null||isNaN(+v)?(v??""):+v;return v??""}));
    const ws=XLSX.utils.aoa_to_sheet(aoa);ws["!cols"]=H.cols.map(c=>({wch:c.w||14}));ws["!merges"]=[{s:{r:0,c:0},e:{r:0,c:H.cols.length-1}}];
    XLSX.utils.book_append_sheet(wb,ws,H.nombre.slice(0,31));
  }
  const out=XLSX.write(wb,{type:"array",bookType:"xlsx"});
  descargar(new Blob([out],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),archivo);
}

/* ---------- Por qué no se pudo validar un comprobante: causas posibles y qué hacer ---------- */
const DIAG_INFO={
  obs_noexiste:{nivel:"bad",titulo:"SUNAT no encuentra el comprobante",porque:"No existe un comprobante con ese RUC, tipo, serie, número, fecha e importe. Suele deberse a una serie o número mal digitados, una fecha o un importe distintos a los emitidos, el RUC de otro emisor, o a que el emisor todavía no lo informó a SUNAT.",accion:"Compáralo con el XML o PDF del comprobante y corrige el registro. Si los datos están bien, pide al emisor que lo informe a SUNAT."},
  obs_anulado:{nivel:"bad",titulo:"Comprobante anulado",porque:"El emisor lo dio de baja ante SUNAT (comunicación de baja o resumen de anulados).",accion:"Pide al emisor el comprobante que lo reemplaza. Un comprobante anulado no sustenta el gasto ni el crédito fiscal."},
  obs_estado:{nivel:"bad",titulo:"Estado del comprobante no válido",porque:"SUNAT informa un estado distinto de ACEPTADO (electrónicos) o AUTORIZADO (físicos).",accion:"Revisa el comprobante con el emisor antes de usarlo como sustento del gasto o del crédito fiscal."},
  obs_noautorizado:{nivel:"bad",titulo:"Comprobante no autorizado",porque:"Es un comprobante físico cuya serie o número no tiene autorización de impresión de SUNAT.",accion:"Pide al emisor un comprobante válido."},
  obs_ruc:{nivel:"bad",titulo:"Contribuyente no activo",porque:"El RUC del emisor figura de baja, suspendido o inhabilitado.",accion:"Compara la fecha de la baja con la de emisión y evalúa con el área contable si el comprobante sustenta el gasto."},
  obs_domicilio:{nivel:"bad",titulo:"Domicilio fiscal no habido",porque:"El emisor figura como NO HABIDO, NO HALLADO, PENDIENTE o POR VERIFICAR.",accion:"Evalúa con el área contable el uso del crédito fiscal de compras a contribuyentes en esa condición."},
  err_datos:{nivel:"warn",titulo:"Datos con formato incorrecto",porque:"La serie, el número, la fecha o el importe no tienen el formato que pide SUNAT (serie de 4 caracteres, número de hasta 8 dígitos, fecha dd/mm/aaaa, importe con 2 decimales).",accion:"Corrige la fila en el registro y vuelve a cargarlo; el detalle indica qué dato falla."},
  err_conexion:{nivel:"warn",titulo:"SUNAT no respondió",porque:"La consulta no llegó a SUNAT, tardó demasiado o SUNAT limitó la cantidad de consultas por minuto.",accion:"Espera unos minutos y pulsa «Validar con SUNAT»: solo se vuelven a consultar los que tuvieron error."},
  err_sunat:{nivel:"warn",titulo:"SUNAT rechazó la consulta",porque:"SUNAT devolvió un mensaje de error para este comprobante, por ejemplo por una fecha futura o un dato que no reconoce.",accion:"Lee el detalle del comprobante, corrige el dato y vuelve a validar."},
  nv_ruc:{nivel:"warn",titulo:"Proveedor sin RUC de 11 dígitos",porque:"El documento del proveedor está vacío o es un DNI o carné de extranjería; la consulta necesita el RUC del emisor.",accion:"Si es un error de digitación, corrige el RUC en CONCAR y vuelve a cargar el registro."},
  nv_empresa:{nivel:"warn",titulo:"Falta elegir la empresa",porque:"En ventas el emisor es la empresa: sin ella no se sabe qué RUC consultar.",accion:"Elige la empresa en «2 · Empresa y periodo»."},
  nv_fecha:{nivel:"warn",titulo:"Sin fecha de emisión",porque:"La fila no tiene una fecha válida en la columna de emisión.",accion:"Revisa la fecha en el registro y vuelve a cargarlo."},
  nv_tipo:{nivel:"muted",titulo:"Tipo de comprobante que SUNAT no valida",porque:"La consulta de validez solo acepta facturas, boletas, liquidaciones de compra, notas de crédito y débito y recibos por honorarios. Tickets, recibos de servicios públicos, DUA y comprobantes de no domiciliados no se consultan aquí.",accion:"Sustenta estos gastos con el documento original (por ejemplo, el recibo de luz o la DUA en el portal de Aduanas)."},
  pendiente:{nivel:"info",titulo:"Sin validar todavía",porque:"Aún no se consultaron en SUNAT.",accion:"Pulsa «Validar con SUNAT»."}
};
const DIAG_ORDEN={bad:0,warn:1,info:2,muted:3};
function diagnosticos(r){
  const d=String(r.detalle||""),out=[];
  if(r.resultado==="no_validable")out.push(/RUC de 11/.test(d)?"nv_ruc":/Elige la empresa/.test(d)?"nv_empresa":/fecha/i.test(d)?"nv_fecha":"nv_tipo");
  else if(r.resultado==="error")out.push(/inválid|invalid/i.test(d)?"err_datos":/conexi|respond|tiempo|timeout|código (5\d\d|429)|minutos|red\b/i.test(d)?"err_conexion":"err_sunat");
  else if(r.resultado==="pendiente")out.push(r.cambio?"cambio":"pendiente");
  else if(r.resultado==="observado"){
    const cp=String(r.estadoCp??"");
    if(cp==="0")out.push(r.pista?"obs_pista":"obs_noexiste");else if(cp==="2")out.push("obs_anulado");else if(cp==="4")out.push("obs_noautorizado");
    if(r.estadoRuc&&r.estadoRuc!=="00")out.push("obs_ruc");
    if(r.condDomiRuc&&r.condDomiRuc!=="00")out.push("obs_domicilio");
    if(!out.length)out.push("err_sunat");
  }
  return out;
}
function tcVentasMal(){return VAL.libros.ventas.map(f=>({f,p:revisarTC(f)})).filter(x=>x.p.length)}
function renderAlertasSunat(libro){
  const box=q("#sunatAlertas");const cuenta={};
  {const meses=[...new Set(VAL.libros.ventas.filter(f=>+f.tc>1.2).map(f=>isoDe(f.fecha)).filter(Boolean).map(i=>i.slice(0,4)+i.slice(5,7)))];if(meses.length)asegurarTC(meses).then(c=>{if(c)renderSunat()})}
  for(const f of VAL.libros[libro])for(const k of diagnosticos(resultadoDe(f)))cuenta[k]=(cuenta[k]||0)+1;
  const claves=Object.keys(cuenta).sort((a,b)=>DIAG_ORDEN[DIAG_INFO[a].nivel]-DIAG_ORDEN[DIAG_INFO[b].nivel]||cuenta[b]-cuenta[a]);
  if(VAL.diag&&VAL.diag!=="tc_dif"&&!/^(est_|fmt_)/.test(VAL.diag)&&!cuenta[VAL.diag])VAL.diag="";
  const tcm=tcVentasMal();
  const fmtC=alertasFmtVentas();box.hidden=!claves.length&&!tcm.length&&!fmtC;if(box.hidden){box.innerHTML="";return}
  const sinValidar=claves.filter(k=>k!=="pendiente").reduce((s,k)=>s+cuenta[k],0);
  box.innerHTML=`<div class="alertas-head"><div><h2>Alertas de la validación</h2><p class="note" style="margin:2px 0 0">${sinValidar?`${sinValidar} comprobante(s) con observaciones o que no se pudieron validar. Cada grupo explica la causa probable y qué hacer.`:fmtC?"Revisa cómo está digitado el registro: cada grupo explica qué está mal y qué hacer.":"Comprobantes pendientes de consultar."}</p></div>
    ${VAL.diag?`<button type="button" class="btn ghost sm" data-diag="">Mostrar todos</button>`:""}</div>
    <div class="alertas-lista">${claves.map(k=>{const D=DIAG_INFO[k];return `<article class="alerta alerta-${D.nivel}${VAL.diag===k?" activa":""}">
      <div class="alerta-head"><span class="chip ${D.nivel}">${cuenta[k]}</span><b>${escH(D.titulo)}</b>
        <button type="button" class="linkbtn" data-diag="${k}" aria-pressed="${VAL.diag===k}">${VAL.diag===k?"Mostrando":"Ver comprobantes"}</button></div>
      <p>${escH(D.porque)}${k==="obs_pista"?ejemplosPista(VAL.libros[libro].map(f=>[f,resultadoDe(f)]).filter(([,r])=>r.pista).map(([f,r])=>[`${f.serie}-${f.numero}`,r.pista])):""}</p><p class="note"><b>Qué hacer:</b> ${escH(D.accion)}</p></article>`}).join("")}${tcm.length?`<article class="alerta alerta-bad${VAL.diag==="tc_dif"?" activa":""}"><div class="alerta-head"><span class="chip bad">${tcm.length}</span><b>${escH(FMT_INFO.fmt_tc.titulo)}</b><button type="button" class="linkbtn" data-diag="tc_dif">${VAL.diag==="tc_dif"?"Mostrando":"Ver comprobantes"}</button></div><p>${escH(FMT_INFO.fmt_tc.porque)}<span class="fmt-ej">${tcm.slice(0,3).map(x=>escH(`${x.f.serie}-${x.f.numero}: ${x.p[0].msg}`)).join("<br>")}</span></p><p class="note"><b>Qué hacer:</b> ${escH(FMT_INFO.fmt_tc.accion)}</p></article>`:""}${fmtC}</div>`;
}

/* ---------- 8e. Validación de Compras: Registro de Compras (Excel), TXT del validador de SUNAT o ambos ----------
   Un solo módulo para las compras:
   · solo el Excel (Registro de Compras de CONCAR, Formato 8.1, o las compras de la liquidación): cada comprobante se
     consulta en la API de SUNAT (función «validar-cpe»);
   · solo el TXT del validador: se revisan los estados que devolvió SUNAT;
   · los dos: se cruzan por RUC + tipo + serie + número, se comparan fecha e importe y los que no están en el TXT
     se consultan en SUNAT.
   En todos los casos se revisa el formato del registro (documento del proveedor, serie y número según el tipo).
   Los archivos se leen solo en el navegador; no se modifican ni se envían a otros servicios (a SUNAT solo va
   RUC, tipo, serie, número, fecha e importe de cada comprobante). Las fórmulas y macros del Excel no se ejecutan. */
const RC={excel:null,txt:null,res:null,orden:{col:"corr",dir:1},guardado:null,validado:false,historial:[],corriendo:false,cancelar:false,progreso:""};
const RC_MAX_EXCEL=15*1024*1024,RC_MAX_TXT=5*1024*1024;
const RC_RES={
  coincide:["ok","Coincide / Validado"],
  dif_importe:["bad","Diferencia de importe"],
  dif_fecha:["bad","Diferencia de fecha"],
  observado:["bad","Estado observado"],
  duplicado:["warn","Duplicado"],
  no_txt:["warn","No encontrado en TXT"],
  solo_txt:["warn","Solo en TXT"],
  pendiente:["info","Por consultar en SUNAT"],
  error:["warn","Error de consulta"],
  no_validable:["muted","No validable"],
  incompleto:["warn","Datos incompletos"]
};
const RC_FLAG={dup_excel:"Clave repetida en el Excel",dup_txt:"Clave repetida en el TXT",dif_importe:"Importe distinto",dif_fecha:"Fecha distinta",observado:"Estado o condición observada",
  moneda:"Importe comparado en moneda extranjera (importe ÷ tipo de cambio)",via_sunat:"No estaba en el TXT: se consultó en SUNAT"};
/* ACEPTADO (electrónicos) y AUTORIZADO (físicos) son estados válidos del comprobante */
const RC_OK={estado:["ACEPTADO","AUTORIZADO"],condicion:["ACTIVO"],domicilio:["HABIDO"]};
const rcTipo=s=>{s=String(s??"").trim().toUpperCase();return /^\d{1,2}$/.test(s)?s.padStart(2,"0"):s};
const rcNum=s=>{s=String(s??"").trim().toUpperCase().replace(/\s+/g,"");return /^\d+$/.test(s)?s.replace(/^0+(?=\d)/,""):s};
const rcSerie=s=>String(s??"").trim().toUpperCase().replace(/\s+/g,"");
const rcClave=(ruc,tipo,serie,numero)=>`${String(ruc??"").replace(/\D/g,"")}|${rcTipo(tipo)}|${rcSerie(serie)}|${rcNum(numero)}`;
const rcFechaISO=t=>{const m=String(t||"").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:""};
/* importe: «2714», «2,714.50», «2714,50» o «-5,369.00» */
function rcImporte(s){
  let t=String(s??"").trim().replace(/\s|S\/\.?|US\$|\$/gi,"");if(!t)return null;
  if(/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)||/^-?\d+,\d{1,2}$/.test(t))t=t.replace(/\./g,"").replace(",",".");else t=t.replace(/,/g,"");
  const n=Number(t);return isFinite(n)?n:null;
}
const ahoraTxt=()=>new Date().toISOString();

/* ---- Formato del registro: documento del proveedor, serie y número según el tipo de comprobante ----
   Tabla 2 de SUNAT (tipo de documento de identidad) y reglas de serie y número de los comprobantes de pago. */
const DOC_IDENT={"0":["Doc. tributario de no domiciliado",15],"1":["DNI",8],"4":["Carné de extranjería",12],"6":["RUC",11],"7":["Pasaporte",12],
  "A":["Cédula diplomática",15],"B":["Doc. de identidad del país de residencia",15],"C":["TIN",15],"D":["IN",15],"E":["TAM",15],"F":["PTP",15],"G":["Salvoconducto",15]};
const docTipoNorm=s=>{s=String(s??"").trim().toUpperCase();return /^\d+$/.test(s)?String(+s):s};
/* comprobantes cuyo emisor siempre tiene RUC; y los que llevan número de hasta 8 dígitos */
const CP_CON_RUC=/^(01|02|03|07|08|12|14)$/,CP_8=/^(01|02|03|04|07|08)$/;
const SERIE_REGLA={
  "01":{re:/^(F[A-Z0-9]{3}|E\d{3}|\d{4})$/,txt:"F + 3 caracteres (F001, FW01), E001 si se emitió en SOL o 4 dígitos si es física (0001)"},
  "03":{re:/^(B[A-Z0-9]{3}|EB\d{2}|\d{4})$/,txt:"B + 3 caracteres (B001, BP01), EB01 si se emitió en SOL o 4 dígitos si es física"},
  "07":{re:/^([FB][A-Z0-9]{3}|E[A-Z0-9]{3}|\d{4})$/,txt:"F o B + 3 caracteres según el comprobante que modifica, E001 o 4 dígitos si es física"},
  "08":{re:/^([FB][A-Z0-9]{3}|E[A-Z0-9]{3}|\d{4})$/,txt:"F o B + 3 caracteres según el comprobante que modifica, E001 o 4 dígitos si es física"},
  "02":{re:/^(E\d{3}|\d{4})$/,txt:"E001 si es electrónico o 4 dígitos si es físico"},
  "04":{re:/^([EF][A-Z0-9]{3}|\d{4})$/,txt:"E o F + 3 caracteres si es electrónica o 4 dígitos si es física"},
  "14":{re:/^([A-Z][A-Z0-9]{3}|\d{1,20})$/,txt:"4 caracteres si es electrónico (SB01, S001) o solo dígitos si es físico"},
  "50":{re:/^\d{3}$/,txt:"el código de la aduana, de 3 dígitos (por ejemplo 118 o 235)"},
  "52":{re:/^\d{3}$/,txt:"el código de la aduana, de 3 dígitos"},
  "53":{re:/^\d{3}$/,txt:"el código de la aduana, de 3 dígitos"},
  "54":{re:/^\d{3}$/,txt:"el código de la aduana, de 3 dígitos"}
};
const tipoTxt=t=>TIPO_CP[t]?TIPO_CP[t].toLowerCase():`tipo ${t}`;
/* f: {tipo, serie, numero, docTipo, doc}; o.exigir8=false para el TXT (el validador suele traer el número sin ceros) */
function revisarFormato(f,o={}){
  const out=[],add=(k,g,nivel,msg)=>out.push({k,g,nivel,msg});
  const tipo=rcTipo(f.tipo),serie=String(f.serie??"").trim().toUpperCase(),num=String(f.numero??"").trim().toUpperCase();
  const dt=docTipoNorm(f.docTipo),doc=String(f.doc??"").trim().toUpperCase().replace(/\s+/g,"");
  /* 1. documento del proveedor */
  if(doc){
    const td=dt||(/^\d{11}$/.test(doc)?"6":/^\d{8}$/.test(doc)?"1":"");
    if(o.conTipoDoc&&!dt)add("fmt_doc_tipo","doc","warn",`Falta el tipo de documento del proveedor${td?` (parece ${DOC_IDENT[td][0]}: ${td})`:" (6 = RUC, 1 = DNI, 4 = carné de extranjería, 7 = pasaporte)"}`);
    else if(dt&&!DOC_IDENT[dt])add("fmt_doc_tipo","doc","warn",`El tipo de documento «${String(f.docTipo).trim()}» no está en la tabla 2 de SUNAT (6 = RUC, 1 = DNI, 4 = carné de extranjería, 7 = pasaporte, 0 = no domiciliado)`);
    if(td==="6"){
      if(!/^\d+$/.test(doc))add("fmt_ruc","doc","bad",`RUC «${doc}» con letras o símbolos: debe tener solo 11 dígitos`);
      else if(doc.length!==11)add("fmt_ruc","doc","bad",`RUC con ${doc.length} dígito(s): debe tener 11${doc.length===8?" (parece un DNI: revisa el tipo de documento)":""}`);
      else if(!/^(10|15|16|17|20)/.test(doc))add("fmt_ruc","doc","bad",`RUC ${doc}: debe empezar con 10, 15, 16, 17 o 20`);
      else if(!rucValido(doc))add("fmt_ruc_dv","doc","bad",`RUC ${doc}: el dígito verificador no corresponde (hay un número mal digitado)`);
    }else if(td==="1"){
      if(!/^\d{8}$/.test(doc))add("fmt_dni","doc","bad",`DNI «${doc}» con ${doc.length} carácter(es): debe tener 8 dígitos${/^\d{11}$/.test(doc)?" (parece un RUC: revisa el tipo de documento)":""}`);
    }else if(td&&DOC_IDENT[td]){
      const [n,max]=DOC_IDENT[td];
      if(doc.length>max||!/^[A-Z0-9]+$/.test(doc))add("fmt_doc","doc","warn",`${n} «${doc}»: hasta ${max} caracteres, solo letras y números`);
    }
    if(!o.ventas&&CP_CON_RUC.test(tipo)&&td&&td!=="6")add("fmt_sin_ruc","doc","bad",`${TIPO_CP[tipo]||"Tipo "+tipo} con ${DOC_IDENT[td]?DOC_IDENT[td][0]:"otro documento"}: el emisor se identifica con su RUC (tipo 6)`);
  }
  /* 2. serie */
  if(serie){
    const R=SERIE_REGLA[tipo];
    if(!/^[A-Z0-9]+$/.test(serie))add("fmt_serie","serie","bad",`Serie «${String(f.serie).trim()}» con espacios o símbolos: solo letras y números`);
    else if(R&&!R.re.test(serie)){
      let m;
      if(tipo==="01"&&/^B/.test(serie))m=`Serie ${serie} es de boleta (empieza con B) y el tipo es 01 factura: revisa el tipo o la serie`;
      else if(tipo==="03"&&/^F/.test(serie))m=`Serie ${serie} es de factura (empieza con F) y el tipo es 03 boleta: revisa el tipo o la serie`;
      else if(tipo==="01"&&/^EB\d{2}$/.test(serie))m=`Serie ${serie} es de boleta emitida en SOL y el tipo es 01 factura: revisa el tipo o la serie`;
      else if(tipo==="01"&&/^\d{3}$/.test(serie))m=`Serie ${serie} de 3 dígitos es un código de aduana (DUA, tipo 50) y el tipo es 01 factura: revisa el tipo`;
      else if(tipo==="03"&&/^E\d{3}$/.test(serie))m=`Serie ${serie} es de factura o de recibo por honorarios emitidos en SOL y el tipo es 03 boleta: revisa el tipo o la serie`;
      else if(tipo==="02"&&/^[FB]/.test(serie))m=`Serie ${serie} es de ${serie[0]==="F"?"factura":"boleta"} y el tipo es 02 recibo por honorarios: revisa el tipo o la serie`;
      else if(CP_8.test(tipo)&&serie.length!==4)m=`Serie con ${serie.length} carácter(es): en ${tipoTxt(tipo)} debe tener 4 (${R.txt})`;
      else m=`Serie ${serie} no corresponde a ${tipoTxt(tipo)}: ${R.txt}`;
      add("fmt_serie","serie","bad",m);
    }else if(R&&((tipo==="01"&&/^F[CD][A-Z0-9]{2}$/.test(serie))||(tipo==="03"&&/^B[CD][A-Z0-9]{2}$/.test(serie))))add("fmt_tipo","serie","warn",`Serie ${serie} suele usarse para notas de ${serie[1]==="C"?"crédito":"débito"} y el tipo registrado es ${tipo} ${tipoTxt(tipo)}: revisa el tipo de comprobante`);
    else if(R&&((tipo==="07"&&/^[FB]D[A-Z0-9]{2}$/.test(serie))||(tipo==="08"&&/^[FB]C[A-Z0-9]{2}$/.test(serie))))add("fmt_tipo","serie","warn",`Serie ${serie} suele usarse para notas de ${serie[1]==="C"?"crédito":"débito"} y el tipo registrado es ${tipo} ${tipoTxt(tipo)}: revisa el tipo de comprobante`);
    else if(!R&&serie.length>20)add("fmt_serie","serie","warn",`Serie con ${serie.length} caracteres: el máximo es 20`);
  }
  /* 3. número */
  if(num){
    if(CP_8.test(tipo)){
      const nd=num.replace(/^0+(?=\d)/,"");
      if(!/^\d+$/.test(num))add("fmt_num","num","bad",`Número «${num}» con letras o símbolos: solo dígitos`);
      else if(nd.length>8)add("fmt_num","num","bad",`Número ${num} con ${nd.length} dígitos: en ${tipoTxt(tipo)} el máximo es 8`);
      else if(o.exigir8!==false&&num.length!==8)add("fmt_num8","num","warn",`Número con ${num.length} dígito(s): debe tener 8 (${nd.padStart(8,"0")})`);
    }else if(num.length>20||!/^[A-Z0-9]+$/.test(num))add("fmt_num","num","warn",`Número «${num}»: hasta 20 caracteres, solo letras y números`);
  }
  return out;
}
const FMT_INFO={
  fmt_ruc:{nivel:"bad",g:"doc",titulo:"RUC del proveedor mal digitado",porque:"El RUC tiene 11 dígitos y empieza con 10 (persona natural), 15, 16, 17 o 20 (empresas). Con otra cantidad de dígitos SUNAT no lo reconoce.",accion:"Copia el RUC desde el comprobante o la Consulta RUC de SUNAT y corrígelo en CONCAR."},
  fmt_ruc_dv:{nivel:"bad",g:"doc",titulo:"RUC con dígito verificador incorrecto",porque:"El último dígito del RUC se calcula con los 10 anteriores. Si no coincide, hay un número mal digitado o dos números cambiados de lugar, aunque tenga 11 dígitos.",accion:"Compáralo con el comprobante o la Consulta RUC y corrígelo en el registro."},
  fmt_dni:{nivel:"bad",g:"doc",titulo:"DNI que no tiene 8 dígitos",porque:"El DNI tiene exactamente 8 dígitos. Si tiene 11, probablemente es un RUC registrado con el tipo de documento 1.",accion:"Corrige el número o el tipo de documento (1 = DNI, 6 = RUC)."},
  fmt_doc:{nivel:"warn",g:"doc",titulo:"Documento de identidad con formato incorrecto",porque:"El carné de extranjería y el pasaporte tienen hasta 12 caracteres; los documentos de no domiciliados, hasta 15. Solo letras y números.",accion:"Revisa el documento del proveedor en el registro."},
  fmt_doc_tipo:{nivel:"warn",g:"doc",titulo:"Tipo de documento del proveedor vacío o no válido",porque:"Cada proveedor lleva el código de la tabla 2 de SUNAT: 6 RUC, 1 DNI, 4 carné de extranjería, 7 pasaporte, 0 no domiciliado.",accion:"Completa el tipo de documento en CONCAR."},
  fmt_sin_ruc:{nivel:"bad",g:"doc",titulo:"Comprobante que exige el RUC del emisor",porque:"Facturas, boletas, notas, recibos por honorarios, tickets y recibos de servicios públicos los emite un contribuyente con RUC. Si el proveedor figura con DNI u otro documento, el tipo o el documento están mal.",accion:"Registra el RUC del emisor (tipo 6). Si el proveedor no tiene RUC, el comprobante debería ser una liquidación de compra (04)."},
  fmt_serie:{nivel:"bad",g:"serie",titulo:"Serie que no corresponde al tipo de comprobante",porque:"Facturas: F + 3 caracteres (o E001 de SOL, o 4 dígitos si es física). Boletas: B + 3 (o EB01). Notas: F o B según el comprobante que modifican. Recibos por honorarios: E001. Siempre 4 caracteres, sin espacios ni guiones. DUA: código de aduana de 3 dígitos.",accion:"Corrige la serie o el tipo de comprobante en el registro."},
  fmt_num:{nivel:"bad",g:"num",titulo:"Número con letras o con más de 8 dígitos",porque:"En facturas, boletas, notas, recibos por honorarios y liquidaciones de compra el número tiene como máximo 8 dígitos y solo números.",accion:"Revisa el número en el comprobante y corrígelo."},
  fmt_num8:{nivel:"warn",g:"num",titulo:"Número que no tiene 8 dígitos",porque:"El número de facturas, boletas, notas, recibos por honorarios y liquidaciones de compra se registra con 8 dígitos, completando con ceros a la izquierda (2713 → 00002713), para que todo el registro tenga el mismo formato y no se dupliquen comprobantes.",accion:"Completa el número con ceros a la izquierda en CONCAR. La página ya lo compara sin los ceros, así que la validación no se ve afectada."}
};
FMT_INFO.fmt_tc={nivel:"bad",g:"tc",titulo:"Tipo de cambio distinto al de SUNAT",porque:"En comprobantes en dólares se usa el tipo de cambio venta que SUNAT publica para la fecha de emisión (en notas de crédito y débito, el de la fecha del comprobante que modifican). Los días sin publicación se usa el del día inmediato anterior.",accion:"Corrige el tipo de cambio en CONCAR con el de SUNAT. Si el comprobante tiene otro criterio aceptado, déjalo anotado en Comentarios."};
const FMT_GRUPO={doc:"Documento del proveedor",serie:"Serie",num:"Número",tc:"Tipo de cambio"};
/* estado recibido en el TXT → causa (mismas explicaciones que la consulta en línea) */
function diagTexto(r){
  const out=[];
  if(r.estado&&!RC_OK.estado.includes(r.estado))out.push(/ANULAD|BAJA/.test(r.estado)?"obs_anulado":/NO AUTORIZ/.test(r.estado)?"obs_noautorizado":/NO EXISTE|NO INFORMADO|NO ENCONTRADO/.test(r.estado)?"obs_noexiste":"obs_estado");
  if(r.condicion&&!RC_OK.condicion.includes(r.condicion))out.push("obs_ruc");
  if(r.domicilio&&!RC_OK.domicilio.includes(r.domicilio))out.push("obs_domicilio");
  return out;
}

/* ---- Lectura del Registro de Compras (Excel) ---- */
function leerRegistroCompras(wb){
  const meta=(wb.Workbook&&wb.Workbook.Sheets)||[];
  const vis=wb.SheetNames.filter(n=>{const m=meta.find(x=>x.name===n);return !(m&&m.Hidden)});
  let hoja=null,hayVentas=false;
  for(const n of vis){const l=libroDeHoja(wb,n,"",vis.length===1);if(l==="compras"){hoja=n;break}if(l==="ventas")hayVentas=true}
  if(!hoja&&hayVentas)throw new Error("El Excel es un Registro de Ventas (Formato 14.1): súbelo en «Validación de Ventas». Aquí va el Registro de Compras (Formato 8.1).");
  if(!hoja)hoja=vis[0];
  const ws=wb.Sheets[hoja];if(!ws||!ws["!ref"])throw new Error("El Excel está vacío.");
  const base=leerRegistro(ws,"compras");
  if(!base)throw new Error("No encontré comprobantes: no hay filas con fecha de emisión, tipo de comprobante, serie y número.");
  if(base.error)throw new Error(`No tiene las columnas requeridas del Formato 8.1 (${base.error}).`);
  const {col,h0,d0}=base;
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  const txt=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:""});
  const lleno=v=>v!=null&&String(v).trim()!=="";
  /* títulos tal como están en el Excel (varias filas y celdas combinadas) */
  const merges=ws["!merges"]||[],rg=XLSX.utils.decode_range(ws["!ref"]);
  const celda=(r,c)=>{const v=(aoa[r]||[])[c];if(lleno(v))return v;const mg=merges.find(m=>r+rg.s.r>=m.s.r&&r+rg.s.r<=m.e.r&&c+rg.s.c>=m.s.c&&c+rg.s.c<=m.e.c);return mg?(aoa[mg.s.r-rg.s.r]||[])[mg.s.c-rg.s.c]:null};
  const ncol=Math.max(...aoa.slice(h0).map(r=>(r||[]).length),0);
  const etiquetas=[];for(let c=0;c<ncol;c++){const p=[];for(let r=h0;r<d0;r++){const t=String(celda(r,c)??"").replace(/\s+/g," ").trim();if(t&&p[p.length-1]!==t)p.push(t)}etiquetas.push(p.join(" ")||`Columna ${XLSX.utils.encode_col(c+rg.s.c)}`)}
  const L=etiquetas.map(nrm);
  const buscar=fn=>L.findIndex(fn);
  const cVen=buscar(t=>/FECHA/.test(t)&&/VMTO|VENCIMIENTO|PAGO/.test(t));
  const cDocTipo=buscar(t=>/IDENTIDAD/.test(t)&&/\bTIPO$/.test(t));
  /* cabecera: RUC, razón social, periodo y moneda */
  const arriba=aoa.slice(0,h0);const tras=re=>{for(const r of arriba){const i=(r||[]).findIndex(v=>re.test(nrm(v)));if(i>=0){const v=(r||[]).slice(i+1).find(lleno);const m=nrm(r[i]).split(":")[1];return v!=null?String(v).trim():(m||"").trim()}}return ""};
  const ruc=rucEncabezado(wb)||"";
  const razon=tras(/^RAZON SOCIAL/).replace(/\s+/g," ");
  let periodo="";const ptxt=nrm(tras(/^PERIODO/))||nrm(arriba.flat().filter(lleno).join(" "));
  {const MS=MESES_UI.map(m=>nrm(m).replace("SEPTIEMBRE","SETIEMBRE"));const m=ptxt.replace(/SEPTIEMBRE/,"SETIEMBRE").match(new RegExp(`(${MS.join("|")})\\D{0,6}(20\\d{2})`));if(m)periodo=`${m[2]}${p2(MS.indexOf(m[1])+1)}`;else{const n=ptxt.match(/\b(20\d{2})(0[1-9]|1[0-2])\b/);if(n)periodo=n[1]+n[2]}}
  const moneda=tras(/^EXPRESADO EN/);
  const esCodigo=v=>(typeof v==="string"&&/^(0?[1-9]|[1-9]\d|R[17])$/.test(v.trim()))||(typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=99);
  const filas=[],problemas=[];
  for(let i=d0;i<aoa.length;i++){
    const r=aoa[i]||[],t=txt[i]||[];
    if(!r.some(lleno))continue;
    const tipoOk=esCodigo(r[col.tipo]);
    const corr=col.corr>=0?String(t[col.corr]??"").trim():"";
    const fecha=fechaTxt(r[col.fecha]);
    if(!tipoOk&&!(/\d/.test(corr)&&fecha))continue;   /* títulos repetidos, totales o notas al pie */
    if(r.some(v=>/^TOTAL/.test(nrm(v)))&&!tipoOk)continue;
    const g=c=>c>=0?String(t[c]??"").trim():"";
    const f={fila:i+1,corr,fecha,fechaOrig:g(col.fecha),fvenc:cVen>=0?(fechaTxt(r[cVen])||g(cVen)):"",tipo:g(col.tipo),serie:g(col.serie),numero:g(col.numero),
      docTipo:g(cDocTipo),doc:col.doc>=0?String(t[col.doc]??"").replace(/\.0+$/,"").trim():"",nombre:col.nombre>=0?String(t[col.nombre]??"").replace(/\s+/g," ").trim():"",
      total:numVal(r[col.total]),totalOrig:g(col.total),tc:col.tc>=0?numVal(r[col.tc]):0,
      igv:Math.round((col.igvs||[]).filter(x=>x.cred).reduce((s2,x)=>s2+Math.abs(numVal(r[x.c])),0)*100)/100,
      fref:col.fref>=0?fechaTxt(r[col.fref]):"",nref:col.nref>=0?`${col.sref>=0?g(col.sref)+"-":""}${g(col.nref)}`.replace(/^-|-$/g,""):"",
      campos:etiquetas.map((e,c)=>[e,String(t[c]??"").trim()])};
    if(typeof r[col.numero]==="number"&&/^0/.test(String(t[col.numero])))f.numero=String(t[col.numero]);
    rcCompletar(f,cDocTipo>=0);
    if(f.falta.length)problemas.push(`Fila ${i+1}: falta ${f.falta.join(", ")}`);
    filas.push(f);
  }
  if(!filas.length)throw new Error("El Excel tiene las columnas del Formato 8.1, pero ninguna fila de comprobantes.");
  return {hoja:hoja.trim(),ruc,razon,periodo,moneda,etiquetas,filas,problemas,primeraFila:d0+1,fuente:"excel"};
}
/* datos faltantes, clave de comparación y revisión de formato de una fila del registro.
   En la liquidación de compra (04) el proveedor no tiene RUC: basta su documento. */
function rcCompletar(f,conTipoDoc){
  const falta=[],tipo=rcTipo(f.tipo),docN=String(f.doc||"").replace(/\D/g,"");
  if(tipo==="04"?!docN:!/^\d{11}$/.test(docN))falta.push(tipo==="04"?"documento del proveedor":docN?"RUC del proveedor (el documento no tiene 11 dígitos)":"RUC del proveedor");
  if(!f.serie)falta.push("serie");if(!f.numero)falta.push("número");if(!f.fecha)falta.push("fecha de emisión");
  f.falta=falta;f.clave=falta.some(x=>x!=="fecha de emisión")?"":rcClave(f.doc,f.tipo,f.serie,f.numero);
  f.formato=revisarFormato(f,{conTipoDoc});
  return f;
}
/* compras de la liquidación (hoja COMPRAS) en el mismo formato que el Registro de Compras */
function rcDesdeLibro(filas,{archivo,hoja,ruc,periodo,razon}){
  const fs=filas.map(x=>rcCompletar({fila:x.fila,corr:x.corr||"",fecha:x.fecha,fechaOrig:x.fecha,fvenc:"",tipo:x.tipo,serie:x.serie,numero:x.numeroOrig||x.numero,
    docTipo:x.docTipo||"",doc:x.docOrig||x.doc,nombre:x.nombre,total:x.total,totalOrig:"",tc:x.tc||0,igv:x.igv||0,fref:x.fref||"",nref:x.nref||"",campos:[]},!!x.docTipo));
  return {hoja:hoja||"COMPRAS",ruc:ruc||"",razon:razon||"",periodo:periodo||"",moneda:"",etiquetas:[],filas:fs,problemas:fs.filter(f=>f.falta.length).map(f=>`Fila ${f.fila}: falta ${f.falta.join(", ")}`),
    primeraFila:fs.length?fs[0].fila:0,archivo,cargadoEn:ahoraTxt(),tam:0,fuente:"liquidacion"};
}
/* la liquidación cargada en «Liquidación y PLAME» o en «Validación de Ventas» trae sus compras aquí,
   salvo que ya se haya cargado a mano un Registro de Compras */
function rcUsarLiquidacion(filas,meta){
  if(!filas.length)return false;
  if(RC.excel&&RC.excel.fuente!=="liquidacion"&&!(RC.excel.ruc===meta.ruc&&RC.excel.periodo===meta.periodo&&RC.excel.archivo===meta.archivo))return false;
  if(RC.res&&RC.res.desdeHistorial)RC.res=null;
  RC.excel=rcDesdeLibro(filas,meta);RC.guardado=null;RC.validado=false;rcRecalcular();rcCargarGuardados();rcAsegurarTC();
  return true;
}

/* ---- Lectura del TXT del Validador ---- */
function leerValidadorTxt(texto){
  const lineas=String(texto||"").replace(/^﻿/,"").split(/\r\n|\n|\r/);
  const conDatos=lineas.map((l,i)=>({n:i+1,l})).filter(x=>x.l.trim());
  if(!conDatos.length)throw new Error("El TXT está vacío.");
  if(!conDatos.some(x=>x.l.includes("|"))){
    const otro=[[";","punto y coma"],["\t","tabulación"],[",","coma"]].find(([s])=>conDatos.filter(x=>x.l.includes(s)).length>conDatos.length/2);
    throw new Error(`El TXT no está separado por «|»${otro?` (parece separado por ${otro[1]})`:""}. Debe tener: RUC | tipo | serie | número | fecha | importe | estado | condición | domicilio.`);
  }
  const ok=[],errores=[];
  for(const {n,l} of conDatos){
    const p=l.split("|").map(x=>x.replace(/[\r\n]/g,"").trim());
    while(p.length>9&&p[p.length-1]==="")p.pop();
    if(n===conDatos[0].n&&/RUC/i.test(p[0])&&!/\d{11}/.test(p[0]))continue;   /* fila de títulos */
    if(p.length<9){errores.push({n,msg:`tiene ${p.length} campo(s); se esperaban 9`,l});continue}
    const [ruc,tipo,serie,numero,fecha,importe,estado,condicion,domicilio]=p;
    const malo=[];
    if(!/^\d{11}$/.test(ruc))malo.push(`RUC con ${ruc.replace(/\D/g,"").length} dígito(s): debe tener 11`);
    if(!/^[0-9A-Z]{1,2}$/i.test(tipo))malo.push("tipo inválido");
    if(!serie)malo.push("sin serie");if(!numero)malo.push("sin número");
    const fN=fechaTxt(fecha);
    {const m=fN.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);const dt=m&&new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));if(!m||dt.getUTCDate()!==+m[1]||dt.getUTCMonth()!==+m[2]-1)malo.push(`fecha inválida (${fecha||"vacía"})`)}
    const imp=rcImporte(importe);if(imp==null)malo.push("importe inválido");
    if(malo.length){errores.push({n,msg:malo.join(", "),l});continue}
    ok.push({linea:n,ruc,tipo,serie,numero,fecha,fechaN:fN,importe:imp,importeOrig:importe,estado:estado.toUpperCase(),condicion:condicion.toUpperCase(),domicilio:domicilio.toUpperCase(),extra:p.slice(9).filter(Boolean),clave:rcClave(ruc,tipo,serie,numero),
      formato:revisarFormato({tipo,serie,numero,doc:ruc,docTipo:"6"},{exigir8:false})});
  }
  if(!ok.length)throw new Error(`Ninguna línea del TXT tiene el formato esperado${errores.length?` (línea ${errores[0].n}: ${errores[0].msg})`:""}.`);
  /* periodo más frecuente de las fechas */
  const per={};for(const x of ok){const k=x.fechaN.slice(6)+x.fechaN.slice(3,5);per[k]=(per[k]||0)+1}
  const periodo=Object.entries(per).sort((a,b)=>b[1]-a[1])[0][0];
  return {lineas:ok,errores,periodo};
}

/* ---- Empresa, periodo y datos para la consulta en línea ---- */
function rcEmpresaRuc(){return (RC.excel&&RC.excel.ruc)||(RC.res&&RC.res.desdeHistorial&&RC.res.ruc)||(typeof CTX!=="undefined"&&CTX.ruc)||""}
function rcPeriodo(){return (RC.excel&&RC.excel.periodo)||(RC.res&&RC.res.desdeHistorial&&RC.res.periodo)||(RC.txt&&RC.txt.periodo)||(typeof CTX!=="undefined"&&CTX.periodo)||""}
function rcEmpresa(){const ruc=rcEmpresaRuc();return ruc?DB.empresas.find(x=>x.ruc===ruc):null}
/* fila del registro → datos de paraSunat(). En la liquidación de compra (04) el emisor es la propia empresa. */
function rcParaApi(f,emp){
  const tipo=rcTipo(f.tipo);
  return {libro:"compras",doc:tipo==="04"?(emp||""):String(f.doc||"").replace(/\D/g,""),tipo,serie:rcSerie(f.serie),numero:rcNum(f.numero),fecha:f.fecha,
    total:f.total,tc:f.tc||0,nombre:f.nombre||"",fila:f.fila,corr:f.corr||""};
}
/* compras de una empresa y periodo para el TXT de consulta, el Excel y las recomendaciones */
function comprasPara(ruc,per){
  if(RC.excel&&RC.excel.ruc&&RC.excel.ruc===ruc&&(!RC.excel.periodo||!per||RC.excel.periodo===per)){
    if(RC._base!==RC.excel){RC._base=RC.excel;RC._api=RC.excel.filas.map(f=>rcParaApi(f,ruc))}
    return RC._api;
  }
  if(VAL.ruc===ruc&&VAL.periodo===per)return VAL.libros.compras;
  return [];
}

/* ---- Validación: cruce con el TXT, consulta en línea y formato ---- */
function armarCompras(){
  const E=RC.excel?RC.excel.filas:[],X=RC.txt?RC.txt.lineas:[],tol=Math.max(0,+q("#rcTol").value||0),emp=rcEmpresaRuc();
  const conTxt=!!RC.txt,conExcel=!!RC.excel,modo=conExcel&&conTxt?"ambos":conExcel?"excel":"txt";
  const porClave=new Map();for(const x of X){if(!porClave.has(x.clave))porClave.set(x.clave,[]);porClave.get(x.clave).push(x)}
  const enExcel={};for(const f of E)if(f.clave)enExcel[f.clave]=(enExcel[f.clave]||0)+1;
  const res=[];
  for(const f of E){
    const xs=f.clave?porClave.get(f.clave)||[]:[],x=xs[0],flags=[];
    const fila={origen:"excel",fila:f.fila,corr:f.corr,ruc:f.doc.replace(/\D/g,"")||f.doc,docTipo:f.docTipo||"",proveedor:f.nombre,tipo:f.tipo,serie:f.serie,numero:f.numero,
      fechaX:f.fecha||f.fechaOrig,fechaT:"",totalX:f.total,totalT:null,dif:null,estado:"",condicion:"",domicilio:"",lineas:xs.map(z=>z.linea),clave:f.clave,tc:f.tc,falta:f.falta,
      fuente:"",formato:[...(f.formato||[]),...revisarTC(f),...(emp&&f.doc.replace(/\D/g,"")===emp&&rcTipo(f.tipo)!=="04"?[{k:"fmt_mismo_ruc",g:"doc",nivel:"warn",msg:`El proveedor tiene el mismo RUC de la empresa (${emp}): revisa; solo es normal en la liquidación de compra (04)`}]:[])],diag:[]};
    if(f.clave&&enExcel[f.clave]>1)flags.push("dup_excel");
    if(xs.length>1)flags.push("dup_txt");
    if(x){
      Object.assign(fila,{fechaT:x.fechaN,totalT:x.importe,estado:x.estado,condicion:x.condicion,domicilio:x.domicilio,fuente:"txt"});
      const a=Math.abs(f.total),b=Math.abs(x.importe);let d=Math.round((a-b)*100)/100;
      if(Math.abs(d)>tol+1e-9&&f.tc>1.2){const d2=Math.round((a/f.tc-b)*100)/100;if(Math.abs(d2)<=tol+1e-9){d=d2;flags.push("moneda")}}
      fila.dif=d;
      if(Math.abs(d)>tol+1e-9)flags.push("dif_importe");
      if(f.fecha&&x.fechaN!==f.fecha)flags.push("dif_fecha");
      fila.diag=diagTexto(fila);if(fila.diag.length)flags.push("observado");
    }else{
      const a=rcParaApi(f,emp),p=paraSunat(a);
      const g0=p.motivo?null:DB.validaciones.get(p.clave),g=p.motivo?{resultado:"no_validable",detalle:p.motivo}:cpeVigenteEn(g0,f,E,x=>rcParaApi(x,emp))||{resultado:"pendiente",detalle:"",cambio:!!g0};
      fila.api=g;fila.claveApi=p.clave;fila.pista=g.pista||"";fila.pistaBuscada=!!g.pistaBuscada;fila.detalle=g.detalle||"";fila.observaciones=g.observaciones||[];fila.validadoEn=g.validadoEn||"";
      if(g.estadoCp!=null||g.estadoRuc){fila.estado=CP_TXT[g.estadoCp]||String(g.estadoCp??"");fila.condicion=RUC_TXT[g.estadoRuc]||String(g.estadoRuc??"");fila.domicilio=DOM_TXT[g.condDomiRuc]||String(g.condDomiRuc??"");fila.fuente="sunat"}
      if(conTxt&&fila.fuente==="sunat")flags.push("via_sunat");
      fila.diag=g.resultado==="valido"||(g.resultado==="pendiente"&&conTxt)?[]:diagnosticos(g);
      if(g.resultado==="observado")flags.push("observado");
    }
    fila.flags=flags;
    if(!f.clave){fila.resultado="incompleto";fila.nota=`Falta ${f.falta.join(", ")}`;fila.diag=[]}
    else if(flags.includes("dup_excel")||flags.includes("dup_txt"))fila.resultado="duplicado";
    else if(x)fila.resultado=flags.includes("dif_importe")?"dif_importe":flags.includes("dif_fecha")?"dif_fecha":flags.includes("observado")?"observado":"coincide";
    else{const g=fila.api.resultado;fila.resultado=g==="valido"?"coincide":g==="observado"?"observado":g==="error"?"error":g==="no_validable"?"no_validable":conTxt?"no_txt":"pendiente"}
    res.push(fila);
  }
  const dupTxt={};for(const x of X)dupTxt[x.clave]=(dupTxt[x.clave]||0)+1;
  for(const x of X){if(enExcel[x.clave])continue;
    const flags=dupTxt[x.clave]>1?["dup_txt"]:[];
    const r={origen:"txt",fila:null,corr:"",ruc:x.ruc,docTipo:"6",proveedor:"",tipo:x.tipo,serie:x.serie,numero:x.numero,fechaX:"",fechaT:x.fechaN,totalX:null,totalT:x.importe,dif:null,
      estado:x.estado,condicion:x.condicion,domicilio:x.domicilio,lineas:[x.linea],clave:x.clave,fuente:"txt",formato:x.formato||[]};
    r.diag=diagTexto(r);if(r.diag.length)flags.push("observado");
    r.flags=flags;
    r.resultado=flags.includes("dup_txt")?"duplicado":conExcel?"solo_txt":flags.includes("observado")?"observado":"coincide";
    res.push(r);
  }
  /* nombre del proveedor para los que solo están en el TXT, si aparece en otra fila del registro */
  const nom={};for(const f of E)if(f.nombre)nom[f.doc.replace(/\D/g,"")]=f.nombre;
  for(const r of res)if(!r.proveedor&&nom[r.ruc])r.proveedor=nom[r.ruc];
  return {filas:res,tol,modo,validadoEn:ahoraTxt(),usuario:DB.user?DB.user.email:"",resumen:resumenCruce(res,E.length,X.length,modo)};
}
function resumenCruce(res,nE,nX,modo){
  const c=k=>res.filter(r=>r.resultado===k).length,fl=k=>res.filter(r=>r.flags.includes(k)).length;
  const coinc=c("coincide"),base=modo==="txt"?nX:nE;
  const fmt=g=>res.filter(r=>(r.formato||[]).some(x=>!g||x.g===g)).length;
  return {modo:modo||"ambos",excel:nE,txt:nX,coincide:coinc,pct:base?Math.round(coinc/base*1000)/10:0,dif_importe:fl("dif_importe"),dif_fecha:fl("dif_fecha"),no_txt:c("no_txt"),solo_txt:c("solo_txt"),
    duplicado:res.filter(r=>r.flags.includes("dup_excel")||r.flags.includes("dup_txt")).length,observado:fl("observado"),incompleto:c("incompleto"),
    pendiente:c("pendiente"),error:c("error"),no_validable:c("no_validable"),via_sunat:fl("via_sunat"),formato:fmt(),fmt_doc:fmt("doc"),fmt_serie:fmt("serie"),fmt_num:fmt("num"),fmt_tc:fmt("tc"),conteo:conteoCompras(res,modo||"ambos")};
}
function rcRecalcular(){
  if(!RC.excel&&!RC.txt){RC.res=null;RC.validado=false;return}
  const prev=RC.res&&!RC.res.desdeHistorial?RC.res:null;
  RC.res=armarCompras();
  if(prev&&RC.guardado){RC.res.validadoEn=prev.validadoEn}
}
/* filas del registro que faltan consultar en SUNAT (las que no están en el TXT) */
function rcPorConsultar(o={}){
  if(!RC.res||RC.res.desdeHistorial||!RC.excel)return [];
  const emp=rcEmpresaRuc(),vistos=new Set(),out=[],porFila=new Map(RC.excel.filas.map(f=>[f.fila,f]));
  for(const r of RC.res.filas){
    if(r.origen!=="excel"||!r.api||!r.clave)continue;const g=r.api.resultado;if(!(g==="pendiente"||g==="error"||(o.reintentar&&cpeReintentar(r.api))||(o.todos&&g!=="no_validable")))continue;
    const f=porFila.get(r.fila);if(!f)continue;
    const a=rcParaApi(f,emp),p=paraSunat(a);if(p.motivo||vistos.has(p.clave))continue;vistos.add(p.clave);out.push(a);
  }
  return out;
}
async function rcCargarGuardados(){
  const emp=rcEmpresaRuc();if(!DB.v3||!/^\d{11}$/.test(emp)||!RC.excel)return;
  const emisores=[...new Set(RC.excel.filas.map(f=>rcParaApi(f,emp).doc).filter(d=>/^\d{11}$/.test(d)))];
  try{
    for(let i=0;i<emisores.length;i+=80){
      const {data,error}=await sb.from("validaciones_cpe").select("*").eq("ruc_empresa",emp).eq("libro","compras").in("ruc_emisor",emisores.slice(i,i+80));
      if(error)throw error;
      for(const x of data||[])DB.validaciones.set(`${x.libro}|${x.ruc_emisor}|${x.cod_comp}|${x.serie}|${x.numero}`,cpeDeFila(x));
    }
    if(RC.res&&!RC.res.desdeHistorial){rcRecalcular();renderCompras()}
  }catch(err){aviso("No se pudieron leer las validaciones de compras guardadas: "+mensajeError(err))}
}
async function rcConsultarSunat(o={}){
  if(RC.corriendo)return 0;
  const lista=o.lista||rcPorConsultar(o);if(!lista.length)return 0;
  const emp=rcEmpresaRuc(),per=rcPeriodo();
  RC.corriendo=true;RC.cancelar=false;RC.progreso="";let hechos=0,errores=0;renderCompras();
  try{
    for(let i=0;i<lista.length&&!RC.cancelar;i+=LOTE_SUNAT){
      const lote=lista.slice(i,i+LOTE_SUNAT);
      const r=await llamarSunat({comprobantes:lote.map(a=>paraSunat(a).req)});
      const guardar=[];
      for(const x of r.resultados||[]){
        const a=lote.find(z=>paraSunat(z).clave===x.id);if(!a)continue;
        const v=cpeNuevo(x,a,r.consultadoEn||ahoraTxt());if(v.resultado==="error")errores++;
        DB.validaciones.set(x.id,v);guardar.push(filaGuardar(a,v,emp,per));
      }
      if(/^\d{11}$/.test(emp)&&/^\d{6}$/.test(per))await guardarResultados(guardar);
      hechos+=lote.length;RC.progreso=`${hechos} de ${lista.length}`;rcRecalcular();renderCompras();
    }
    if(!RC.cancelar){const nP=await pistasDe(lista,{emp,per,guardar:/^\d{11}$/.test(emp)&&/^\d{6}$/.test(per),progreso:(h,t)=>{RC.progreso=`buscando la causa ${h} de ${t}`;renderCompras()}});if(nP)setTimeout(()=>aviso(`Se encontró la causa de ${nP} comprobante(s) que SUNAT no encontraba: revisa «SUNAT lo encuentra con otro dato».`),3400);rcRecalcular()}
    if(RC.cancelar)aviso(`Consulta detenida: ${hechos} de ${lista.length} comprobantes consultados en SUNAT.`);
    else if(errores)aviso(`${errores} comprobante(s) con error de consulta: pulsa otra vez «Validar comprobantes» para reintentarlos.`);
  }catch(err){aviso(err.message);VAL.conexion={configurado:false,mensaje:err.message}}
  finally{RC.corriendo=false;RC.progreso="";rcRecalcular();renderCompras()}
  return hechos;
}

/* ---- Carga de archivos ---- */
function rcExt(f,exts){return exts.some(e=>f.name.toLowerCase().endsWith(e))}
/* cualquiera de los dos recuadros acepta el Excel o el TXT: se reconoce por la extensión */
function rcCargarArchivo(file){return rcExt(file,[".txt",".csv"])?rcCargarTxt(file):rcCargarExcel(file)}
async function rcCargarExcel(file){
  const info=q("#rcExcelInfo");
  try{
    if(!rcExt(file,[".xlsx",".xlsm",".xls"]))throw new Error("El registro debe ser un Excel (.xlsx, .xlsm o .xls).");
    if(!file.size)throw new Error("El archivo está vacío.");
    if(file.size>RC_MAX_EXCEL)throw new Error(`El archivo pesa ${(file.size/1048576).toFixed(1)} MB; el máximo es 15 MB.`);
    let wb;try{wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true,cellFormula:false,bookVBA:false})}catch(e){throw new Error("No se pudo abrir: ¿es un Excel válido?")}
    let r;
    try{r=leerRegistroCompras(wb)}
    catch(e){
      /* ¿es una liquidación con hoja de compras? */
      const {res,hojas}=leerRegistros(wb,file.name);
      if(!res.compras.length)throw e;
      const d=ENGINE.detectar(wb,file.name);const emp=d.empresa||DB.empresas.find(x=>x.ruc===rucEncabezado(wb));
      r=rcDesdeLibro(res.compras,{archivo:file.name,hoja:hojas.compras,ruc:emp?emp.ruc:(rucEncabezado(wb)||""),periodo:d.periodo?`${d.periodo.y}${p2(d.periodo.m)}`:"",razon:emp?emp.nombre:""});
      r.fuente="excel";
    }
    if(RC.res&&RC.res.desdeHistorial)RC.res=null;
    RC.excel={...r,archivo:file.name,cargadoEn:ahoraTxt(),tam:file.size};RC.guardado=null;RC.validado=false;
    if(r.ruc&&DB.empresas.some(e=>e.ruc===r.ruc))ctxDesde({ruc:r.ruc,periodo:r.periodo||CTX.periodo},"compras");
    rcRecalcular();rcCargarGuardados();rcAsegurarTC();
    aviso(`Registro de Compras: ${r.filas.length} comprobante(s) leídos`);
  }catch(err){RC.excel=null;rcRecalcular();info.hidden=false;info.className="rc-info bad";info.textContent=err.message;q("#rcExcelNombre").textContent=file.name;aviso(err.message);renderCompras(true);return}
  renderCompras();
}
async function rcCargarTxt(file){
  const info=q("#rcTxtInfo");
  try{
    if(!rcExt(file,[".txt",".csv"]))throw new Error("El validador debe ser un archivo de texto (.txt).");
    if(!file.size)throw new Error("El archivo está vacío.");
    if(file.size>RC_MAX_TXT)throw new Error(`El archivo pesa ${(file.size/1048576).toFixed(1)} MB; el máximo es 5 MB.`);
    const buf=new Uint8Array(await file.arrayBuffer());
    let texto=new TextDecoder("utf-8").decode(buf);if(texto.includes("�"))texto=new TextDecoder("windows-1252").decode(buf);
    if(/\u0000/.test(texto)||/^PK/.test(texto))throw new Error("No es un archivo de texto: ¿subiste un Excel en lugar del TXT?");
    const r=leerValidadorTxt(texto);
    if(RC.res&&RC.res.desdeHistorial)RC.res=null;
    RC.txt={...r,archivo:file.name,cargadoEn:ahoraTxt(),tam:file.size};RC.guardado=null;RC.validado=false;rcRecalcular();
    aviso(`Validador: ${r.lineas.length} línea(s) leídas${r.errores.length?`, ${r.errores.length} con error`:""}`);
  }catch(err){RC.txt=null;rcRecalcular();info.hidden=false;info.className="rc-info bad";info.textContent=err.message;q("#rcTxtNombre").textContent=file.name;aviso(err.message);renderCompras(true);return}
  renderCompras();
}
async function rcValidar(){
  if(!RC.excel&&!RC.txt){aviso("Carga el Registro de Compras (Excel), el TXT del validador o ambos");return}
  if(RC.corriendo)return;
  rcRecalcular();RC.guardado=null;RC.orden={col:"corr",dir:1};renderCompras();
  const n=rcPorConsultar({reintentar:true}).length;
  if(n)await rcConsultarSunat({reintentar:true});
  rcRecalcular();RC.validado=true;renderCompras();
  const s=RC.res.resumen;
  aviso(`Validación lista: ${s.coincide} de ${s.modo==="txt"?s.txt:s.excel} validados (${s.pct}%)${s.formato?` · ${s.formato} con errores de formato`:""}`);
  await rcGuardarHistorial();
}
async function rcGuardarHistorial(){
  if(!DB.v5||!RC.res||RC.res.desdeHistorial)return;
  const e=rcEmpresa(),R=RC.res,E=RC.excel,T=RC.txt;
  const fila={ruc_empresa:rcEmpresaRuc(),razon_social:(e&&e.nombre)||(E&&E.razon)||"",periodo:rcPeriodo(),archivo_excel:E?E.archivo:"",archivo_txt:T?T.archivo:(E?"Consulta en línea de SUNAT":""),
    cargado_excel_en:E?E.cargadoEn:null,cargado_txt_en:T?T.cargadoEn:null,tolerancia:R.tol,resumen:{...R.resumen,errores_txt:T?T.errores.length:0,problemas_excel:E?E.problemas.length:0},
    resultados:R.filas.slice(0,5000).map(({falta,api,claveApi,...r})=>r),usuario_email:DB.user.email};
  if(!/^\d{11}$/.test(fila.ruc_empresa)||!/^\d{6}$/.test(fila.periodo)){aviso("Validación lista, pero no se guardó en el historial: elige la empresa y el periodo en la barra de arriba.");return}
  const {data,error}=await sb.from("validaciones_compras").insert(fila).select("id,ruc_empresa,razon_social,periodo,archivo_excel,archivo_txt,cargado_excel_en,cargado_txt_en,tolerancia,resumen,usuario_id,usuario_email,creado_en").single();
  if(error){aviso("Los resultados se muestran, pero no se pudieron guardar en el historial: "+mensajeError(error));return}
  RC.historial.unshift(data);RC.guardado=data.id;renderRcHistorial();renderCtx();renderVencimientos();renderCompras();
}

/* ---- Filtros, orden y tabla ---- */
const RC_COLS_TODAS=[["corr","Correlativo"],["ruc","RUC"],["proveedor","Proveedor"],["tipo","Tipo"],["serie","Serie"],["numero","Número"],["fechaX","Fecha Excel"],["fechaT","Fecha TXT"],
  ["totalX","Total Excel","num"],["totalT","Total TXT","num"],["estado","Estado"],["condicion","Contribuyente"],["domicilio","Domicilio"],["resultado","Resultado"]];
function rcCols(modo){
  if(modo==="excel")return RC_COLS_TODAS.filter(([k])=>!["fechaT","totalT"].includes(k)).map(c=>c[0]==="fechaX"?["fechaX","Emisión"]:c[0]==="totalX"?["totalX","Importe","num"]:c);
  if(modo==="txt")return RC_COLS_TODAS.filter(([k])=>!["corr","proveedor","fechaX","totalX"].includes(k)).map(c=>c[0]==="fechaT"?["fechaT","Emisión"]:c[0]==="totalT"?["totalT","Importe","num"]:c);
  return RC_COLS_TODAS;
}
let RC_COLS=RC_COLS_TODAS;
/* un filtro puede ser un resultado, una marca (diferencia, observado…), una causa (anulado, no habido…) o un error de formato */
function rcCumple(r,k){
  if(!k)return true;
  if(k==="est_formato")return (r.formato||[]).length>0;
  if(k.startsWith("est_")){const m=RC.res&&(RC.res.modo||(RC.res.resumen&&RC.res.resumen.modo));return r.origen===(m==="txt"?"txt":"excel")&&estCompras(r)===k.slice(4)}
  if(k==="duplicado")return r.flags.includes("dup_excel")||r.flags.includes("dup_txt");
  if(k==="formato")return (r.formato||[]).length>0;
  if(k.startsWith("fmtg_"))return (r.formato||[]).some(x=>x.g===k.slice(5));
  if(k.startsWith("fmt_"))return (r.formato||[]).some(x=>x.k===k);
  if(DIAG_INFO[k])return (r.diag||[]).includes(k);
  if(RC_FLAG[k]&&k!=="no_txt")return r.flags.includes(k);
  return r.resultado===k;
}
function rcFiltrar(){
  if(!RC.res)return [];
  const fr=q("#rcFRes").value,fp=nrm(q("#rcFProv").value),ft=q("#rcFTipo").value,fd=q("#rcFDesde").value,fh=q("#rcFHasta").value,fb=q("#rcFBuscar").value.trim().toUpperCase().replace(/\s+/g,"");
  return RC.res.filas.filter(r=>{
    if(!rcCumple(r,fr))return false;
    if(fp&&!nrm(`${r.ruc} ${r.proveedor}`).includes(fp))return false;
    if(ft&&rcTipo(r.tipo)!==ft)return false;
    const iso=rcFechaISO(r.fechaX)||rcFechaISO(r.fechaT);
    if(fd&&(!iso||iso<fd))return false;if(fh&&(!iso||iso>fh))return false;
    if(fb){const a=`${rcSerie(r.serie)}-${r.numero}`,b=`${rcSerie(r.serie)}-${rcNum(r.numero)}`;const i=fb.lastIndexOf("-"),fz=i>0?`${fb.slice(0,i)}-${rcNum(fb.slice(i+1))}`:rcNum(fb);
      if(!a.includes(fb)&&!b.includes(fb)&&!b.includes(fz)&&!String(r.numero).includes(fb)&&!rcNum(r.numero).includes(fz))return false}
    return true;
  });
}
function rcOrdenar(filas){
  const {col,dir}=RC.orden;
  const val=r=>{const v=r[col];if(col==="fechaX"||col==="fechaT")return rcFechaISO(v)||"";if(col==="totalX"||col==="totalT")return v==null?-Infinity:+v;
    if(col==="corr"){const m=String(v||"").match(/\d+/g);return r.origen==="txt"?"~"+String(r.lineas[0]).padStart(8,"0"):(m?m.join("").padStart(12,"0"):String(v||""))}
    if(col==="numero")return String(rcNum(v)).padStart(12,"0");if(col==="resultado")return RC_RES[v][1];return String(v??"")};
  return filas.slice().sort((a,b)=>{const x=val(a),y=val(b);return (x<y?-1:x>y?1:0)*dir});
}
const rcFmtDe=(r,g)=>(r.formato||[]).filter(x=>x.g===g);
/* al cargar comprobantes en dólares se trae el tipo de cambio de SUNAT de esos meses */
function rcAsegurarTC(){
  const filas=RC.excel?RC.excel.filas:[];const meses=[...new Set(filas.filter(f=>+f.tc>1.2).flatMap(f=>[isoDe(f.fecha),isoDe(f.fref)]).filter(Boolean).map(i=>i.slice(0,4)+i.slice(5,7)))];
  if(meses.length)asegurarTC(meses).then(c=>{if(c){rcRecalcular();renderCompras()}});
}
function rcCelda(r,k){
  const dif=(k==="fechaX"||k==="fechaT")&&r.flags.includes("dif_fecha")||(k==="totalX"||k==="totalT")&&r.flags.includes("dif_importe");
  const fg={ruc:"doc",serie:"serie",numero:"num"}[k],fm=fg?rcFmtDe(r,fg):[];
  const est=k==="estado"||k==="condicion"||k==="domicilio";
  let v=r[k],html;
  if(k==="totalX"||k==="totalT")html=v==null?'<span class="note">—</span>':money(v)+(k==="totalT"&&r.dif&&r.flags.includes("dif_importe")?`<div class="note">dif. ${money(r.dif)}</div>`:"");
  else if(est)html=v?`<span class="chip ${RC_OK[k].includes(v)?"ok":"bad"}">${escH(v)}</span>`:'<span class="note">—</span>';
  else if(k==="resultado"){const [cl,tx]=RC_RES[v];
    html=`<span class="chip ${cl}">${tx}</span>${r.flags.filter(f=>f!==v).map(f=>`<div class="note">${escH(RC_FLAG[f])}</div>`).join("")}`
      +(r.diag||[]).filter(d=>d!=="pendiente").map(d=>`<div class="diag-t" title="${escH(DIAG_INFO[d].porque)}">${escH(DIAG_INFO[d].titulo)}</div>`).join("")
      +(r.pista?`<div class="fmt-t fmt-bad pista-t">${escH(r.pista)}</div>`:"")+(r.formato||[]).map(x=>`<div class="fmt-t fmt-${x.nivel}">${escH(x.msg)}</div>`).join("")}
  else if(k==="corr")html=r.origen==="txt"?`<span class="note">TXT línea ${r.lineas[0]}</span>`:`${escH(v||"")}<div class="note">fila ${r.fila}</div>`;
  else if(k==="proveedor")html=escH(v||"")||'<span class="note">—</span>';
  else if(k==="ruc")html=(v?escH(v):'<span class="note">—</span>')+(r.docTipo&&docTipoNorm(r.docTipo)!=="6"?`<div class="note">${escH(DOC_IDENT[docTipoNorm(r.docTipo)]?DOC_IDENT[docTipoNorm(r.docTipo)][0]:"Doc. "+r.docTipo)}</div>`:"");
  else html=v===""||v==null?'<span class="note">—</span>':escH(v);
  const cls=[k==="totalX"||k==="totalT"?"num":"",dif?"dif":"",fm.length?(fm.some(x=>x.nivel==="bad")?"fmt-bad":"fmt-warn"):"",k==="proveedor"?"wrap":"",["ruc","serie","numero","fechaX","fechaT","corr"].includes(k)?"mono":""].filter(Boolean).join(" ");
  return `<td${cls?` class="${cls}"`:""}${fm.length?` title="${escH(fm.map(x=>x.msg).join(" · "))}"`:""}>${html}</td>`;
}
function renderCompras(conError){
  if(!DB.user)return;
  q("#rcV5").hidden=DB.v5;
  const E=RC.excel,T=RC.txt,R=RC.res;
  /* encabezado: empresa y periodo */
  const e=rcEmpresa(),ruc=rcEmpresaRuc(),per=rcPeriodo();
  q("#rcTitulo").innerHTML=e?`${marca(e)} ${escH(e.nombre)}`:E&&E.razon?escH(E.razon):"Validación de Compras";
  q("#rcSub").textContent=E||T||R?[ruc&&`RUC ${ruc}`,per&&`Periodo ${perLabel(per).toUpperCase()}`,E&&E.moneda&&`Expresado en ${E.moneda.toLowerCase()}`].filter(Boolean).join(" · ")
    :"Sube el Registro de Compras (Excel), el TXT del validador de SUNAT o los dos: valida cada comprobante y revisa cómo está registrado";
  const re=q("#rcEmpresa");re.hidden=!(E&&E.ruc&&!e);if(!re.hidden)re.innerHTML=`<span class="chip warn">Empresa no registrada</span> <button class="linkbtn" data-go="empresas">Agregarla en Empresas</button>`;
  /* archivos */
  const fi=(box,nombre,x,detalle)=>{if(!x){if(!conError){q(box).hidden=true}return}q(box).hidden=false;q(box).className="rc-info";q(box).innerHTML=detalle;q(nombre).textContent=x.archivo};
  if(!E&&!conError)q("#rcExcelNombre").textContent="Registro de Compras de CONCAR (Formato 8.1) o liquidación con hoja de compras (.xlsx)";
  if(!T&&!conError)q("#rcTxtNombre").textContent="Resultado de la consulta masiva de SUNAT, separado por «|»";
  const nFmt=E?E.filas.filter(f=>f.formato.length).length:0;
  fi("#rcExcelInfo","#rcExcelNombre",E,E&&`<b>${E.filas.length}</b> comprobante(s) · ${E.fuente==="liquidacion"?`hoja «${escH(E.hoja)}», cargada junto con las ventas`:`hoja «${escH(E.hoja)}» desde la fila ${E.primeraFila}`} · periodo ${E.periodo?perLabel(E.periodo).toLowerCase():"no indicado"} · cargado ${fechaHora(E.cargadoEn)}${E.problemas.length?`<div class="rc-warn">${E.problemas.length} fila(s) con datos incompletos: ${escH(E.problemas.slice(0,3).join(" · "))}${E.problemas.length>3?"…":""}</div>`:""}${nFmt?`<div class="rc-warn">${nFmt} fila(s) con errores de formato (documento, serie o número): ver «Alertas».</div>`:""}`);
  fi("#rcTxtInfo","#rcTxtNombre",T,T&&`<b>${T.lineas.length}</b> línea(s) leída(s) · fechas de ${perLabel(T.periodo).toLowerCase()} · cargado ${fechaHora(T.cargadoEn)}${T.errores.length?`<div class="rc-warn">${T.errores.length} línea(s) no se pudieron leer: ${escH(T.errores.slice(0,3).map(x=>`línea ${x.n}: ${x.msg}`).join(" · "))}${T.errores.length>3?"…":""}</div>`:""}${E&&E.periodo&&T.periodo!==E.periodo?`<div class="rc-warn">Las fechas del TXT son mayormente de ${perLabel(T.periodo).toLowerCase()} y el registro es de ${perLabel(E.periodo).toLowerCase()}: revisa que sean de la misma empresa y periodo.</div>`:""}`);
  const listo=!!(E||T)&&!(R&&R.desdeHistorial),pend=rcPorConsultar().length,pendR=rcPorConsultar({reintentar:true}).length;
  const b=q("#rcValidar");b.disabled=!listo||RC.corriendo;
  b.textContent=RC.corriendo?`Consultando SUNAT… ${RC.progreso||""}`:pendR?`Validar comprobantes (${pendR} con SUNAT)`:"Validar comprobantes";
  q("#rcCancelar").hidden=!RC.corriendo;q("#rcReconsultar").hidden=!(R&&!R.desdeHistorial&&E)||RC.corriendo;
  q("#rcEstadoCarga").textContent=R&&R.desdeHistorial?"Validación guardada (solo lectura). Carga los archivos para validar de nuevo."
    :RC.corriendo?"Consultando cada comprobante en SUNAT…"
    :R&&(RC.guardado||RC.validado)?`Validado ${fechaHora(R.validadoEn)}${R.modo==="ambos"?` con tolerancia S/ ${R.tol.toFixed(2)}`:""}${RC.guardado?" · guardado en el historial":DB.v5?"":" · solo en esta pestaña (falta la actualización v5)"}${pend?` · ${pend} sin respuesta de SUNAT: vuelve a pulsar «Validar comprobantes» para reintentar`:""}`
    :!E&&!T?"Sube el Excel, el TXT o los dos para empezar."
    :pend?`Revisión de formato lista. Pulsa «Validar comprobantes»: se consultarán en SUNAT ${pend} comprobante(s)${T?" que no están en el TXT":""} y se guardará en el historial.`
    :`Revisión lista${T&&E?" (registro cruzado con el TXT)":""}. Pulsa «Validar comprobantes» para guardarla en el historial${DB.v5?"":" (falta la actualización v5)"}.`;
  renderRcTxtSol();
  q("#rcVacio").hidden=!!R;q("#rcTrabajo").hidden=!R;
  renderRcHistorial();
  if(!R)return;
  const s=R.resumen,modo=R.modo||s.modo||"ambos";RC_COLS=rcCols(modo);
  const fsel=q("#rcFRes").value;
  {const c=s.conteo||conteoCompras(R.filas,modo);q("#rcConteoBox").innerHTML=htmlConteo(c,"data-rcf",fsel,c.soloTxt?`y ${c.soloTxt} línea(s) del TXT que no están en el registro`:"")}
  const kpi=(t,v,sub,cl,f)=>`<button type="button" class="kpi-btn${fsel===f&&f?" activo":""}" ${f!=null?`data-rcf="${f}"`:"disabled"}><div class="eyebrow">${t}</div><div class="v"${cl?` style="color:var(--${cl})"`:""}>${v}</div><div class="s">${sub}</div></button>`;
  const rev=modo==="excel"?[["Observados",s.observado,"anulados, no existen, de baja o no habidos","bad","observado"],["Por consultar",s.pendiente,"aún sin respuesta de SUNAT","info","pendiente"],["Error de consulta",s.error,"SUNAT no respondió","warn","error"],["No validables",s.no_validable,"tickets, servicios públicos o sin RUC","","no_validable"],["Duplicados",s.duplicado,"clave repetida","warn","duplicado"],["Incompletos",s.incompleto,"sin RUC, serie o número","warn","incompleto"]]
    :modo==="txt"?[["Observados",s.observado,"no ACEPTADO, ACTIVO o HABIDO","bad","observado"],["Duplicados",s.duplicado,"clave repetida","warn","duplicado"]]
    :[["Dif. de importe",s.dif_importe,"importe distinto","bad","dif_importe"],["Dif. de fecha",s.dif_fecha,"fecha distinta","bad","dif_fecha"],["No están en TXT",s.no_txt,s.via_sunat?`sin consultar · ${s.via_sunat} validado(s) en SUNAT`:"en el Excel, no en el TXT","warn","no_txt"],["Solo en TXT",s.solo_txt,"no figuran en el registro","warn","solo_txt"],["Duplicados",s.duplicado,"clave repetida","warn","duplicado"],["Observados",s.observado,"no ACEPTADO, ACTIVO o HABIDO","bad","observado"]];
  const nrev=rev.reduce((t,x)=>t+(x[4]==="pendiente"||x[4]==="no_validable"?0:+x[1]||0),0);
  q("#rcKpis").innerHTML=(R.desdeHistorial?`<div class="rc-hist-aviso">Viendo la validación guardada el ${fechaHora(R.validadoEn)} por ${escH(R.usuario)} · ${escH(R.archivos)} <button class="linkbtn" id="rcCerrarHist">Cerrar</button></div>`:"")
    +`<div class="kgrp"><div class="eyebrow">Cargados</div><div class="kgrp-row">${kpi("Registro (Excel)",modo==="txt"?"—":s.excel,modo==="txt"?"no cargado":"comprobantes importados",null,modo==="txt"?null:"")}${kpi("Validador (TXT)",modo==="excel"?"—":s.txt,modo==="excel"?"se consulta en SUNAT":"líneas leídas",null,null)}</div></div>`
    +`<div class="kgrp kgrp-ok"><div class="eyebrow">Resultado</div><div class="kgrp-row">${kpi(modo==="ambos"?"Coinciden":"Válidos",`${s.coincide} <small>${s.pct}%</small>`,modo==="ambos"?"RUC, tipo, serie, número, fecha e importe":"aceptados, activos y habidos","ok","coincide")}</div></div>`
    +`<div class="kgrp kgrp-rev"><div class="eyebrow">Por revisar · ${nrev}</div><div class="kgrp-row kgrp-6">${rev.map(x=>kpi(x[0],x[1],x[2],x[1]?x[3]:"",x[4])).join("")}</div></div>`
    +`<div class="kgrp kgrp-fmt"><div class="eyebrow">Registro mal digitado · ${s.formato||0} comprobante(s)</div><div class="kgrp-row kgrp-4">${kpi("Documento del proveedor",s.fmt_doc||0,"RUC de 11 dígitos, DNI de 8, dígito verificador",s.fmt_doc?"bad":"","fmtg_doc")}${kpi("Serie",s.fmt_serie||0,"4 caracteres según el tipo (F, B, E001…)",s.fmt_serie?"bad":"","fmtg_serie")}${kpi("Número",s.fmt_num||0,"8 dígitos con ceros a la izquierda",s.fmt_num?"warn":"","fmtg_num")}${kpi("Tipo de cambio",s.fmt_tc||0,"venta de SUNAT de la fecha de emisión",s.fmt_tc?"bad":"","fmtg_tc")}</div></div>`;
  renderRcAlertas();
  /* opciones de filtros */
  const tipos=[...new Set(R.filas.map(r=>rcTipo(r.tipo)).filter(Boolean))].sort();
  const ft=q("#rcFTipo"),vt=ft.value;ft.innerHTML=`<option value="">Todos</option>`+tipos.map(t=>`<option value="${escH(t)}">${escH(t)}${TIPO_CP[t]?" · "+escH(TIPO_CP[t]):""}</option>`).join("");ft.value=tipos.includes(vt)?vt:"";
  const fr=q("#rcFRes");
  const cont=k=>R.filas.filter(r=>rcCumple(r,k)).length;
  const causas=[...new Set(R.filas.flatMap(r=>r.diag||[]))].filter(k=>k!=="pendiente");
  const fmts=Object.keys(FMT_INFO).filter(k=>cont(k));
  fr.innerHTML=`<option value="">Todos</option><optgroup label="Conteo">${CONTEO_IT.map(([k,,t])=>`<option value="est_${k}">${t} (${cont("est_"+k)})</option>`).join("")}</optgroup><optgroup label="Resultado">${Object.entries(RC_RES).filter(([k])=>cont(k)||k===fsel).map(([k,[,t]])=>`<option value="${k}">${t} (${cont(k)})</option>`).join("")}</optgroup>`
    +(causas.length?`<optgroup label="Por qué no valida">${causas.map(k=>`<option value="${k}">${escH(DIAG_INFO[k].titulo)} (${cont(k)})</option>`).join("")}</optgroup>`:"")
    +`<optgroup label="Registro mal digitado"><option value="formato">Todos con errores de formato (${s.formato||0})</option>${Object.keys(FMT_GRUPO).map(g=>`<option value="fmtg_${g}">${FMT_GRUPO[g]} (${s["fmt_"+g]||0})</option>`).join("")}${fmts.map(k=>`<option value="${k}">· ${escH(FMT_INFO[k].titulo)} (${cont(k)})</option>`).join("")}</optgroup>`;
  fr.value=fsel;if(fr.value!==fsel)fr.value="";
  const provs=new Map();for(const r of R.filas)if(r.ruc)provs.set(r.ruc,r.proveedor||provs.get(r.ruc)||"");
  q("#rcProveedores").innerHTML=[...provs].map(([r,n])=>`<option value="${escH(r)}">${escH(n)}</option>`).join("");
  renderRcTabla();
}
function renderRcTabla(){
  const R=RC.res;if(!R)return;
  const filas=rcOrdenar(rcFiltrar());RC.vista=filas;
  q("#rcCabecera").innerHTML=RC_COLS.map(([k,t,n])=>`<th${n?' class="num"':""} aria-sort="${RC.orden.col===k?(RC.orden.dir>0?"ascending":"descending"):"none"}"><button type="button" class="th-sort" data-rcsort="${k}">${t}<span aria-hidden="true">${RC.orden.col===k?(RC.orden.dir>0?" ▲":" ▼"):""}</span></button></th>`).join("");
  q("#rcConteo").textContent=`${filas.length} de ${R.filas.length} fila(s)${filas.length!==R.filas.length?" con los filtros elegidos":""}.`;
  q("#rcFilas").innerHTML=filas.length?filas.map(r=>`<tr class="rc-fila rc-${r.resultado}${(r.formato||[]).length?" rc-fmt":""}" tabindex="0" data-rcdet="${R.filas.indexOf(r)}">${RC_COLS.map(([k])=>rcCelda(r,k)).join("")}</tr>`).join(""):`<tr class="empty-row"><td colspan="${RC_COLS.length}">Ningún comprobante coincide con los filtros.</td></tr>`;
}
const RC_ALERTA={
  dif_importe:["bad","El importe del registro no coincide con el del validador","Puede ser un error de digitación, un tipo de cambio distinto o una nota de crédito o débito registrada por otro monto.","Compara con el comprobante (XML o PDF) y corrige el registro si corresponde."],
  dif_fecha:["bad","La fecha de emisión no coincide","El comprobante existe, pero con otra fecha de emisión en SUNAT.","Corrige la fecha en el registro; si la consulta se hizo con otra fecha, vuelve a generarla."],
  no_txt:["warn","No están en el TXT del validador","El TXT no tiene una línea con el mismo RUC, tipo, serie y número. Puede que no se incluyeran en la consulta masiva o que la serie o el número difieran. No significa que el comprobante sea inválido.","Pulsa «Validar comprobantes»: se consultan uno por uno en SUNAT."],
  solo_txt:["warn","Están en el TXT, pero no en el registro","SUNAT validó comprobantes que no figuran en este Registro de Compras.","Revisa si falta registrarlos en CONCAR o si son de otro periodo o empresa."],
  duplicado:["warn","Claves repetidas","El mismo RUC, tipo, serie y número aparece más de una vez en el Excel o en el TXT. No se eliminó ni se fusionó ninguna fila.","Revisa si es un registro doble y corrígelo en el origen."],
  incompleto:["warn","Filas con datos incompletos","Faltan el RUC de 11 dígitos del proveedor, la serie o el número, y no se puede formar la clave de comparación.","Completa esos datos en el registro y vuelve a cargarlo."]
};
function renderRcAlertas(){
  const R=RC.res,box=q("#rcAlertas"),s=R.resumen,fsel=q("#rcFRes").value;
  const tarjeta=(k,nivel,titulo,porque,accion,n)=>`<article class="alerta alerta-${nivel}${fsel===k?" activa":""}"><div class="alerta-head"><span class="chip ${nivel}">${n}</span><b>${escH(titulo)}</b><button type="button" class="linkbtn" data-rcf="${k}" aria-pressed="${fsel===k}">${fsel===k?"Mostrando":"Ver comprobantes"}</button></div>
      <p>${porque}</p><p class="note"><b>Qué hacer:</b> ${escH(accion)}</p></article>`;
  const out=[];
  /* 1. por qué no valida: estado del comprobante, contribuyente y domicilio (del TXT o de la consulta) */
  const causas={};for(const r of R.filas)for(const d of r.diag||[])if(d!=="pendiente")causas[d]=(causas[d]||0)+1;
  const valores={};for(const r of R.filas)for(const d of r.diag||[]){const v=d==="obs_ruc"?r.condicion:d==="obs_domicilio"?r.domicilio:/^obs_/.test(d)?r.estado:"";if(v){valores[d]=valores[d]||{};valores[d][v]=(valores[d][v]||0)+1}}
  for(const k of Object.keys(causas).sort((a,b)=>DIAG_ORDEN[DIAG_INFO[a].nivel]-DIAG_ORDEN[DIAG_INFO[b].nivel]||causas[b]-causas[a])){const D=DIAG_INFO[k];
    out.push([DIAG_ORDEN[D.nivel],tarjeta(k,D.nivel,D.titulo,escH(D.porque)+(k==="obs_pista"?ejemplosPista(R.filas.filter(r=>r.pista).map(r=>[r.origen==="txt"?`línea ${r.lineas[0]}`:`fila ${r.fila}`,r.pista])):"")+(k!=="obs_pista"&&valores[k]?` Valores recibidos: ${Object.entries(valores[k]).map(([v,c])=>`<b>${escH(v)}</b> (${c})`).join(", ")}.`:""),D.accion,causas[k])])}
  /* 2. cruce con el TXT */
  for(const [k,[nv,t,p,a]] of Object.entries(RC_ALERTA))if(s[k])out.push([DIAG_ORDEN[nv],tarjeta(k,nv,t,escH(p),a,s[k])]);
  /* 3. formato del registro */
  for(const [k,F] of Object.entries(FMT_INFO)){const filas=R.filas.filter(r=>(r.formato||[]).some(x=>x.k===k));if(!filas.length)continue;
    const ej=filas.slice(0,3).map(r=>`${r.origen==="txt"?`línea ${r.lineas[0]}`:`fila ${r.fila}`}: ${(r.formato.find(x=>x.k===k)||{}).msg}`);
    out.push([DIAG_ORDEN[F.nivel]+.5,tarjeta(k,F.nivel,F.titulo,escH(F.porque)+`<span class="fmt-ej">${ej.map(escH).join("<br>")}${filas.length>3?"<br>…":""}</span>`,F.accion,filas.length)])}
  if(RC.excel&&!R.desdeHistorial){const sin=mesesSinTC(RC.excel.filas);if(sin.length)out.push([2,`<article class="alerta alerta-info"><div class="alerta-head"><span class="chip info">${RC.excel.filas.filter(f=>+f.tc>1.2).length}</span><b>Falta el tipo de cambio de SUNAT</b></div><p>Hay comprobantes en dólares de ${sin.map(p=>perLabel(p).toLowerCase()).join(", ")}, pero ese mes todavía no tiene el tipo de cambio de SUNAT cargado, así que no se pudo revisar.</p><p class="note"><b>Qué hacer:</b> ${DB.admin?'cárgalo en <button class="linkbtn" data-go="config">Configuración → Tipo de cambio SUNAT</button>.':"pide a la administradora que lo cargue en Configuración → Tipo de cambio SUNAT."}</p></article>`])}
  if(RC.txt&&RC.txt.errores.length)out.push([1,`<article class="alerta alerta-warn"><div class="alerta-head"><span class="chip warn">${RC.txt.errores.length}</span><b>Líneas del TXT que no se pudieron leer</b></div><p>${RC.txt.errores.slice(0,6).map(x=>`Línea ${x.n}: ${escH(x.msg)}`).join(" · ")}${RC.txt.errores.length>6?"…":""}</p><p class="note"><b>Qué hacer:</b> revisa esas líneas en el TXT; no se usaron en la comparación.</p></article>`]);
  box.hidden=!out.length;
  box.innerHTML=box.hidden?"":`<div class="alertas-head"><div><h2>Alertas de la validación</h2><p class="note" style="margin:2px 0 0">Por qué no se aceptan, qué está mal registrado y qué hacer. Pulsa «Ver comprobantes» para filtrar la tabla.</p></div>${fsel?`<button type="button" class="btn ghost sm" data-rcf="">Mostrar todos</button>`:""}</div>
    <div class="alertas-lista">${out.sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join("")}</div>`;
}
function rcDetalle(i){
  const r=RC.res.filas[i];if(!r)return;
  const f=r.origen==="excel"&&RC.excel&&!RC.res.desdeHistorial?RC.excel.filas.find(x=>x.fila===r.fila):null;
  const x=r.lineas.map(n=>RC.txt&&!RC.res.desdeHistorial?RC.txt.lineas.find(z=>z.linea===n):null).filter(Boolean);
  q("#dlgRcEyebrow").textContent=r.origen==="txt"?`TXT del validador · línea ${r.lineas[0]}`:`Registro de Compras · fila ${r.fila}${r.corr?` · ${r.corr}`:""}`;
  q("#dlgRcTitulo").textContent=`${rcTipo(r.tipo)} ${r.serie}-${r.numero}`;
  const cmp=(t,a,b,ok)=>`<tr><th>${t}</th><td class="mono">${a===""||a==null?"—":escH(a)}</td><td class="mono">${b===""||b==null?"—":escH(b)}</td><td>${ok==null?"":ok?'<span class="chip ok">Coincide</span>':'<span class="chip bad">Distinto</span>'}</td></tr>`;
  const hay=r.origen==="excel"&&r.lineas.length,api=r.fuente==="sunat";
  const [cl,tx]=RC_RES[r.resultado];
  const fuenteTxt=api?"SUNAT (consulta en línea)":"Validador (TXT)";
  const diag=(r.diag||[]).filter(d=>d!=="pendiente"||!RC.txt);
  q("#dlgRcCuerpo").innerHTML=`<div><span class="chip ${cl}">${tx}</span> ${r.flags.map(fl=>`<span class="chip muted">${escH(RC_FLAG[fl])}</span>`).join(" ")}${r.nota?` <span class="note">${escH(r.nota)}</span>`:""}</div>
    ${(r.formato||[]).length?`<div class="fmt-box"><div class="eyebrow">Registro mal digitado</div><ul>${r.formato.map(z=>`<li class="fmt-${z.nivel}">${escH(z.msg)}<div class="note">${escH(FMT_INFO[z.k].accion)}</div></li>`).join("")}</ul></div>`:""}
    ${diag.length?`<div class="fmt-box"><div class="eyebrow">Por qué no valida y qué hacer</div><ul>${diag.map(d=>`<li><b>${escH(DIAG_INFO[d].titulo)}.</b> ${escH(DIAG_INFO[d].porque)}<div class="note"><b>Qué hacer:</b> ${escH(DIAG_INFO[d].accion)}</div></li>`).join("")}</ul>${r.detalle&&api?`<p class="note">Respuesta de SUNAT: ${escH(r.detalle)}${(r.observaciones||[]).length?` · ${escH(r.observaciones.join(" · "))}`:""}</p>`:""}</div>`:""}
    ${rcDetalleExtra(r,f,i)}
    <div class="scroll"><table class="rc-cmp"><thead><tr><th>Dato</th><th>Registro (Excel)</th><th>${fuenteTxt}</th><th></th></tr></thead><tbody>
      ${cmp(r.docTipo&&docTipoNorm(r.docTipo)!=="6"?`Documento del proveedor (${escH(DOC_IDENT[docTipoNorm(r.docTipo)]?DOC_IDENT[docTipoNorm(r.docTipo)][0]:r.docTipo)})`:"RUC proveedor",r.origen==="txt"?"":r.ruc,hay||r.origen==="txt"||api?r.ruc:"",hay?true:null)}
      ${cmp("Proveedor",r.proveedor,"",null)}
      ${cmp("Tipo",r.origen==="txt"?"":r.tipo,hay||r.origen==="txt"||api?(x[0]?x[0].tipo:r.tipo):"",hay?true:null)}
      ${cmp("Serie",r.origen==="txt"?"":r.serie,hay||r.origen==="txt"||api?(x[0]?x[0].serie:r.serie):"",hay?true:null)}
      ${cmp("Número",r.origen==="txt"?"":r.numero,hay||r.origen==="txt"||api?(x[0]?x[0].numero:r.numero):"",hay?true:null)}
      ${cmp("Fecha de emisión",f?f.fechaOrig||r.fechaX:r.fechaX,x[0]?x[0].fecha:api?r.fechaX:r.fechaT,hay?!r.flags.includes("dif_fecha"):null)}
      ${cmp("Importe total",r.totalX==null?"":(f&&f.totalOrig)||money(r.totalX),r.totalT==null?"":(x[0]?x[0].importeOrig:money(r.totalT)),hay?!r.flags.includes("dif_importe"):null)}
      ${hay&&r.dif?`<tr><th>Diferencia</th><td colspan="3" class="mono">${money(r.dif)} (tolerancia S/ ${RC.res.tol.toFixed(2)})${r.flags.includes("moneda")?` · comparado como ${money(Math.abs(r.totalX))} ÷ T.C. ${r.tc}`:""}</td></tr>`:""}
      ${cmp("Estado del comprobante","",r.estado,r.estado?RC_OK.estado.includes(r.estado):null)}
      ${cmp("Condición del contribuyente","",r.condicion,r.condicion?RC_OK.condicion.includes(r.condicion):null)}
      ${cmp("Condición de domicilio","",r.domicilio,r.domicilio?RC_OK.domicilio.includes(r.domicilio):null)}
    </tbody></table></div>
    ${api&&r.validadoEn?`<p class="note">Consultado en SUNAT el ${fechaHora(r.validadoEn)}</p>`:""}
    ${x.length?`<div><div class="eyebrow">Línea${x.length>1?"s":""} del TXT</div>${x.map(z=>`<div class="mono rc-linea">${z.linea}: ${escH([z.ruc,z.tipo,z.serie,z.numero,z.fecha,z.importeOrig,z.estado,z.condicion,z.domicilio,...z.extra].join("|"))}|</div>`).join("")}</div>`:""}
    ${f&&f.campos.length?`<details><summary>Todas las columnas del registro (fila ${f.fila})</summary><div class="scroll"><table class="rc-campos"><tbody>${f.campos.map(([k,v])=>`<tr><th>${escH(k)}</th><td class="mono">${v?escH(v):'<span class="note">vacío</span>'}</td></tr>`).join("")}</tbody></table></div></details>`:RC.res.desdeHistorial?`<p class="note">Validación guardada: el detalle de todas las columnas solo está disponible con los archivos cargados.</p>`:""}`;
  q("#dlgRc").showModal();
}
/* ---- TXT para la consulta masiva de SOL, armado desde el Registro de Compras ---- */
function renderRcTxtSol(){
  const box=q("#rcTxtSol");if(!box)return;
  const E=RC.excel;box.hidden=!E||(RC.res&&RC.res.desdeHistorial);if(box.hidden)return;
  const lista=E.filas.map(f=>rcParaApi(f,rcEmpresaRuc()));
  const {out,excl}=lineasTxtLista(lista,q("#rcTxtSoloPend").checked);
  const bloques=[];for(let i=0;i<out.length;i+=TXT_MAX)bloques.push(out.slice(i,i+TXT_MAX).join("\r\n"));
  RC.txtBloques=bloques;
  q("#rcTxtSolResumen").innerHTML=out.length?`<b>${out.length}</b> comprobante(s) en <b>${bloques.length}</b> archivo(s) de hasta ${TXT_MAX} líneas${excl.length?` · ${excl.length} no entran en la consulta masiva (tickets, servicios públicos, recibos por honorarios o sin RUC)`:""}.`:"No hay comprobantes para la consulta masiva.";
  q("#rcTxtSolBloques").innerHTML=bloques.map((b,i)=>`<article class="panel file"><header><div><div class="fn">Archivo ${i+1} de ${bloques.length}</div><div class="desc">${b.split("\r\n").length} comprobante(s)</div></div>
      <div class="row" style="gap:6px"><button class="btn sm" type="button" data-rctxt-copy="${i}">Copiar</button><button class="btn ghost sm" type="button" data-rctxt-dl="${i}">Descargar .txt</button></div></header>
    <textarea class="txt-area" readonly rows="${Math.min(10,b.split("\r\n").length+1)}" data-rctxt-area="${i}" aria-label="TXT ${i+1}">${escH(b)}</textarea></article>`).join("");
}
/* ---- Exportación a Excel (con el color de la empresa) ---- */
async function rcExportar(soloFiltrados){
  const R=RC.res;if(!R)return;
  const filas=soloFiltrados?(RC.vista||rcFiltrar()):rcOrdenar(R.filas);
  if(!filas.length){aviso("No hay filas para exportar con estos filtros");return}
  const e=rcEmpresa(),razon=(e&&e.nombre)||(RC.excel&&RC.excel.razon)||R.razon||"EMPRESA",per=rcPeriodo(),modo=R.modo||(R.resumen&&R.resumen.modo)||"ambos";
  const titulo=`${razon.toUpperCase()} - VALIDACION DE COMPRAS - ${perLabel(per).toUpperCase()}`;
  const filtro=soloFiltrados?rcDescFiltros():"";
  const conX=modo!=="txt",conT=modo!=="excel";
  const C=[["corr",{h:"Correlativo",w:14},conX],["doctipo",{h:"Tipo doc.",w:7},conX],["ruc",{h:"RUC / documento",w:14,tipo:"entero"},true],["proveedor",{h:"Proveedor",w:34,al:"left",wrap:true},conX],
    ["tipo",{h:"Tipo",w:6},true],["serie",{h:"Serie",w:8},true],["numero",{h:"Número",w:12},true],["fechaX",{h:modo==="ambos"?"Fecha Excel":"Fecha emisión",w:12,tipo:"fecha"},conX],["fechaT",{h:modo==="ambos"?"Fecha TXT":"Fecha emisión",w:12,tipo:"fecha"},conT],
    ["totalX",{h:modo==="ambos"?"Total Excel":"Importe total",w:13,tipo:"importe"},conX],["totalT",{h:modo==="ambos"?"Total TXT":"Importe total",w:13,tipo:"importe"},conT],["dif",{h:"Diferencia",w:11,tipo:"importe"},modo==="ambos"],
    ["tc",{h:"T.C.",w:8,tipo:"numero"},true],["estado",{h:"Estado comprobante",w:14},true],["condicion",{h:"Condición contribuyente",w:14},true],["domicilio",{h:"Condición domicilio",w:13},true],["fuente",{h:"Validado con",w:11},modo!=="txt"],
    ["resultado",{h:"Resultado",w:20},true],["porque",{h:"Por qué no valida",w:34,al:"left",wrap:true},true],["formato",{h:"Registro mal digitado",w:42,al:"left",wrap:true},true],["obs",{h:"Observaciones",w:30,al:"left",wrap:true},true]].filter(x=>x[2]);
  const cols=C.map(x=>x[1]),idx=k=>C.findIndex(x=>x[0]===k);
  const val=(r,k)=>({corr:r.origen==="txt"?`TXT línea ${r.lineas[0]}`:(r.corr||`fila ${r.fila}`),doctipo:r.docTipo||"",ruc:r.ruc,proveedor:r.proveedor,tipo:r.tipo,serie:r.serie,numero:r.numero,fechaX:r.fechaX,fechaT:r.fechaT,
    totalX:r.totalX,totalT:r.totalT,dif:r.dif||(r.dif===0?0:""),tc:+r.tc>1.2?+r.tc:"",estado:r.estado,condicion:r.condicion,domicilio:r.domicilio,fuente:r.fuente==="txt"?"TXT":r.fuente==="sunat"?"SUNAT":"",resultado:RC_RES[r.resultado][1],
    porque:[...(r.diag||[]).filter(d=>d!=="pendiente").map(d=>DIAG_INFO[d].titulo),r.pista].filter(Boolean).join(" · "),formato:(r.formato||[]).map(x=>x.msg).join(" · "),obs:[...r.flags.map(f=>RC_FLAG[f]),r.nota,r.fuente==="sunat"&&r.resultado!=="coincide"?r.detalle:""].filter(Boolean).join(" · ")})[k];
  const fila=r=>C.map(([k])=>val(r,k));
  const color=lista=>(k,i)=>{const r=lista[k],c=C[i][0];
    if(c==="resultado")return r.resultado==="coincide"?XL.verde:RC_RES[r.resultado][0]==="bad"?XL.rojo:RC_RES[r.resultado][0]==="muted"||r.resultado==="pendiente"?null:XL.ambar;
    if((c==="fechaX"||c==="fechaT")&&r.flags.includes("dif_fecha"))return XL.rojo;if(["totalX","totalT","dif"].includes(c)&&r.flags.includes("dif_importe"))return XL.rojo;
    if(["estado","condicion","domicilio"].includes(c)){const v=r[c];if(v&&!RC_OK[c].includes(v))return XL.rojo}
    if(c==="porque"&&(r.diag||[]).some(d=>d!=="pendiente"))return XL.rojo;
    const g={ruc:"doc",doctipo:"doc",serie:"serie",numero:"num",tc:"tc"}[c];if(g){const fm=rcFmtDe(r,g);if(fm.length)return fm.some(x=>x.nivel==="bad")?XL.rojo:XL.ambar}
    if(c==="formato"&&(r.formato||[]).length)return r.formato.some(x=>x.nivel==="bad")?XL.rojo:XL.ambar;
    return null};
  const s=soloFiltrados?resumenCruce(filas,filas.filter(r=>r.origen==="excel").length,filas.filter(r=>r.totalT!=null).length,modo):R.resumen;
  const resumen=[["Empresa",razon],["RUC",rcEmpresaRuc()],["Periodo",perLabel(per).toUpperCase()],
    ...(conX?[["Registro de Compras (Excel)",`${(RC.excel&&RC.excel.archivo)||R.archivoExcel||""}${RC.excel?` · cargado ${fechaHora(RC.excel.cargadoEn)}`:""}`]]:[]),
    ...(conT?[["Validador (TXT)",`${(RC.txt&&RC.txt.archivo)||R.archivoTxt||""}${RC.txt?` · cargado ${fechaHora(RC.txt.cargadoEn)}`:""}`]]:[["Validación","Consulta en línea de SUNAT, comprobante por comprobante"]]),
    ["Validado",`${fechaHora(R.validadoEn)} por ${R.usuario||""}`],...(modo==="ambos"?[["Tolerancia de importe",`S/ ${R.tol.toFixed(2)}`]]:[]),
    ...(soloFiltrados?[["Filtro aplicado",filtro]]:[]),
    ...(conX?[["Comprobantes del registro (Excel)",s.excel]]:[]),...(conT?[["Líneas del validador (TXT)",s.txt]]:[]),[modo==="ambos"?"Coinciden / validados":"Válidos",`${s.coincide} (${s.pct}%)`],
    ...(modo==="ambos"?[["Diferencia de importe",s.dif_importe],["Diferencia de fecha",s.dif_fecha],["No encontrados en TXT",s.no_txt],["Solo en TXT",s.solo_txt],["Validados en SUNAT (no estaban en el TXT)",s.via_sunat||0]]:[]),
    ...(modo==="excel"?[["Por consultar",s.pendiente||0],["Error de consulta",s.error||0],["No validables",s.no_validable||0]]:[]),
    ["Duplicados",s.duplicado],["Estado observado",s.observado],...(conX?[["Datos incompletos",s.incompleto]]:[]),
    ["Registro mal digitado (comprobantes)",s.formato||0],["· Documento del proveedor",s.fmt_doc||0],["· Serie",s.fmt_serie||0],["· Número",s.fmt_num||0],["· Tipo de cambio",s.fmt_tc||0],...(s.conteo?[["",""],["CONTEO POR ARCHIVO",""],...filasConteo(s.conteo)]:[])];
  const difs=filas.filter(r=>r.resultado!=="coincide"||(r.formato||[]).length);
  const base=`VALIDACION_COMPRAS_${nombreArchivo(razon)}_${per}${soloFiltrados?"_FILTRADO":""}.xlsx`;
  await exportarFormato(base,[
    {nombre:"Resumen",titulo,subtitulo:soloFiltrados?`Solo filas filtradas: ${filtro}`:"",cols:[{h:"Concepto",w:40,al:"left",negrita:true},{h:"Valor",w:70,al:"left",wrap:true}],filas:resumen.map(([a,b])=>[a,String(b)])},
    {nombre:"Detalle",titulo,subtitulo:filtro?`Filtro: ${filtro}`:"",cols,filas:filas.map(fila),color:color(filas)},
    {nombre:"Por revisar",titulo:`${titulo} - POR REVISAR`,cols,filas:difs.map(fila),color:color(difs)}
  ],{color:e?colorDe(e):null,logo:await logoParaExcel(e)});
}
function rcDescFiltros(){
  const p=[];const fr=q("#rcFRes");if(fr.value)p.push(`«${fr.options[fr.selectedIndex].text.replace(/\s*\(\d+\)$/,"").replace(/^·\s*/,"")}»`);if(q("#rcFProv").value.trim())p.push(`proveedor «${q("#rcFProv").value.trim()}»`);
  if(q("#rcFTipo").value)p.push(`tipo ${q("#rcFTipo").value}`);if(q("#rcFDesde").value)p.push(`desde ${q("#rcFDesde").value.split("-").reverse().join("/")}`);
  if(q("#rcFHasta").value)p.push(`hasta ${q("#rcFHasta").value.split("-").reverse().join("/")}`);if(q("#rcFBuscar").value.trim())p.push(`serie/número «${q("#rcFBuscar").value.trim()}»`);
  return p.join(" · ")||"sin filtros";
}
/* ---- Historial ---- */
function renderRcHistorial(){
  const tb=q("#rcHistFilas");if(!tb)return;
  if(!DB.v5){q("#rcHistNota").textContent="El historial se activa al ejecutar supabase_actualizacion_v5.sql en Supabase.";tb.innerHTML=`<tr class="empty-row"><td colspan="8">Sin historial: falta la actualización v5 de la base de datos.</td></tr>`;return}
  const ruc=rcEmpresaRuc();
  const todas=q("#rcHistTodas").checked||!ruc;
  const lista=RC.historial.filter(h=>todas||h.ruc_empresa===ruc);
  q("#rcHistNota").textContent=`Cada validación se guarda con la empresa, el periodo, los archivos, la fecha y el usuario.${todas?"":" Mostrando solo esta empresa."}`;
  tb.innerHTML=lista.length?lista.slice(0,60).map(h=>{const e=DB.empresas.find(x=>x.ruc===h.ruc_empresa);const s=h.resumen||{};const base=s.modo==="txt"?s.txt:s.excel;return `<tr${RC.res&&RC.res.histId===h.id?' class="sel"':""}>
    <td class="note">${fechaHora(h.creado_en)}</td><td>${e?marca(e)+" "+escH(e.nombre):escH(h.razon_social||h.ruc_empresa)}</td><td>${perLabel(h.periodo)}</td>
    <td class="wrap note" style="max-width:260px">${[h.archivo_excel,h.archivo_txt].filter(Boolean).map(escH).join("<br>")}</td><td class="num">${base??"—"}</td><td class="num">${s.coincide??"—"}${s.pct!=null?` <span class="note">(${s.pct}%)</span>`:""}${s.conteo?`<div class="note">${s.conteo.aceptado} aceptados · ${s.conteo.rechazado} rechazados</div>`:""}</td>
    <td class="note">${escH(h.usuario_email||"")}</td>
    <td style="white-space:nowrap"><button class="btn ghost sm" type="button" data-rchist="${h.id}">Ver</button>${DB.user&&h.usuario_id===DB.user.id?` <button class="linkbtn bad" type="button" data-rchistdel="${h.id}" aria-label="Eliminar validación">Eliminar</button>`:""}</td></tr>`}).join("")
    :`<tr class="empty-row"><td colspan="8">${todas?"Todavía no hay validaciones guardadas.":"Esta empresa todavía no tiene validaciones guardadas."}</td></tr>`;
}
async function rcAbrirHistorial(id){
  const h=RC.historial.find(x=>x.id===id);if(!h)return;
  const {data,error}=await sb.from("validaciones_compras").select("resultados").eq("id",id).single();
  if(error){aviso("No se pudo abrir: "+mensajeError(error));return}
  if(!data||!Array.isArray(data.resultados)||!data.resultados.length){aviso("Esta validación guardada no tiene el detalle de comprobantes");return}
  RC.excel=null;RC.txt=null;
  const s=h.resumen||{};
  RC.res={filas:(data.resultados||[]).map(r=>({flags:[],lineas:[],formato:[],diag:[],...r})),tol:+h.tolerancia,modo:s.modo||"ambos",validadoEn:h.creado_en,usuario:h.usuario_email,resumen:{modo:"ambos",...s},desdeHistorial:true,histId:id,
    ruc:h.ruc_empresa,razon:h.razon_social,periodo:h.periodo,archivoExcel:h.archivo_excel,archivoTxt:h.archivo_txt,archivos:[h.archivo_excel,h.archivo_txt].filter(Boolean).join(" · ")};
  RC.guardado=id;["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");
  renderCompras();q("#rcTrabajo").scrollIntoView({behavior:"smooth",block:"start"});
}
async function rcEliminarHistorial(id){
  if(!await confirmar("Eliminar validación","Se eliminará del historial esta validación de compras. Los archivos originales no se tocan.","Eliminar"))return;
  const {error}=await sb.from("validaciones_compras").delete().eq("id",id);
  if(error){aviso("No se pudo eliminar: "+mensajeError(error));return}
  RC.historial=RC.historial.filter(x=>x.id!==id);if(RC.res&&RC.res.histId===id){RC.res=null;RC.guardado=null;rcRecalcular()}renderCompras();aviso("Validación eliminada del historial");
}
function rcLimpiar(){
  RC.excel=null;RC.txt=null;RC.res=null;RC.guardado=null;RC.validado=false;q("#rcExcel").value="";q("#rcTxt").value="";
  ["#rcExcelInfo","#rcTxtInfo"].forEach(s=>q(s).hidden=true);
  ["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");renderCompras();
}
function enlazarCompras(){
  for(const id of ["#rcExcel","#rcTxt"])q(id).addEventListener("change",e=>{const fs=[...e.target.files];fs.forEach(f=>rcCargarArchivo(f));e.target.value=""});
  for(const id of ["#rcDropExcel","#rcDropTxt"]){
    const d=q(id);d.addEventListener("dragover",e=>{e.preventDefault();d.classList.add("over")});d.addEventListener("dragleave",()=>d.classList.remove("over"));
    d.addEventListener("drop",e=>{e.preventDefault();d.classList.remove("over");[...e.dataTransfer.files].forEach(f=>rcCargarArchivo(f))});
  }
  q("#rcValidar").addEventListener("click",rcValidar);
  q("#rcCancelar").addEventListener("click",()=>{RC.cancelar=true});
  q("#rcLimpiar").addEventListener("click",rcLimpiar);
  q("#rcTol").addEventListener("change",()=>{const t=q("#rcTol");if(!(+t.value>=0))t.value="0.01";if(+t.value>1)t.value="1";if(RC.res&&!RC.res.desdeHistorial){RC.guardado=null;RC.validado=false;rcRecalcular();renderCompras()}});
  ["#rcFRes","#rcFTipo","#rcFDesde","#rcFHasta"].forEach(s=>q(s).addEventListener("change",()=>{renderCompras()}));
  ["#rcFProv","#rcFBuscar"].forEach(s=>q(s).addEventListener("input",renderRcTabla));
  q("#rcFLimpiar").addEventListener("click",()=>{["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");renderCompras()});
  q("#rcXlsTodo").addEventListener("click",()=>rcExportar(false));
  q("#rcXlsFiltro").addEventListener("click",()=>rcExportar(true));
  q("#rcHistTodas").addEventListener("change",renderRcHistorial);
  q("#rcTxtSoloPend").addEventListener("change",renderRcTxtSol);
  q("#sec-compras").addEventListener("click",e=>{
    const s=e.target.closest("[data-rcsort]");if(s){const k=s.dataset.rcsort;RC.orden=RC.orden.col===k?{col:k,dir:-RC.orden.dir}:{col:k,dir:1};renderRcTabla();return}
    const f=e.target.closest("[data-rcf]");if(f){const k=f.dataset.rcf,sel=q("#rcFRes");sel.value=sel.value===k?"":k;renderCompras();if(sel.value)q("#rcFilas").closest("section").scrollIntoView({behavior:"smooth",block:"start"});return}
    const h=e.target.closest("[data-rchist]");if(h){rcAbrirHistorial(+h.dataset.rchist);return}
    const hd=e.target.closest("[data-rchistdel]");if(hd){rcEliminarHistorial(+hd.dataset.rchistdel);return}
    if(e.target.closest("#rcCerrarHist")){RC.res=null;RC.guardado=null;rcRecalcular();renderCompras();return}
    const tc=e.target.closest("[data-rctxt-copy]");if(tc){const i=+tc.dataset.rctxtCopy;copiarTexto(RC.txtBloques[i],q(`[data-rctxt-area="${i}"]`));return}
    const td=e.target.closest("[data-rctxt-dl]");if(td){const i=+td.dataset.rctxtDl,n=RC.txtBloques.length,e2=rcEmpresa();
      descargar(new Blob([RC.txtBloques[i]+"\r\n"],{type:"text/plain"}),`CONSULTA_MASIVA_COMPRAS_${nombreArchivo(e2?e2.nombre:rcEmpresaRuc())||"EMPRESA"}_${rcPeriodo()}${n>1?"_"+(i+1):""}.txt`);return}
    const tr=e.target.closest("[data-rcdet]");if(tr)rcDetalle(+tr.dataset.rcdet);
  });
  q("#rcFilas").addEventListener("keydown",e=>{const tr=e.target.closest("[data-rcdet]");if(tr&&(e.key==="Enter"||e.key===" ")){e.preventDefault();rcDetalle(+tr.dataset.rcdet)}});
}

/* =====================================================================
   9b. Versión 9: logos de empresas, avisos por correo, tipo de cambio SUNAT
       y asientos para CONCAR (ventas, compras, planilla y bancos)
   ===================================================================== */
const esFaltaTabla=err=>/does not exist|schema cache|Could not find the table|relation/i.test(String(err&&err.message));

/* ---------- 1. Logo de cada empresa (espacio privado «logos» de Supabase) ---------- */
const LOGOS={url:{},cargado:false,max:1024*1024,lado:256};
async function cargarLogos(){
  if(!DB.v7)return;
  const con=DB.empresas.filter(e=>e.logo);if(!con.length){LOGOS.url={};return}
  try{
    const {data,error}=await sb.storage.from("logos").createSignedUrls(con.map(e=>e.logo),60*60*12);
    if(error)throw error;
    LOGOS.url={};(data||[]).forEach((x,i)=>{if(x&&x.signedUrl)LOGOS.url[con[i].ruc]=x.signedUrl});
  }catch(err){LOGOS.url={}}
  LOGOS.cargado=true;
}
const iniciales=n=>String(n||"").replace(/\b(S\.?A\.?C?\.?|E\.?I\.?R\.?L\.?|S\.?R\.?L\.?|SOCIEDAD|ANONIMA|CERRADA|DE|DEL|Y|LA|EL|LOS)\b/gi," ").trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase()||"·";
/* marca de la empresa: su logo, o un punto de su color si no tiene */
function marca(e,grande){
  if(!e)return "";
  const u=LOGOS.url[e.ruc];
  if(u)return `<img class="emp-logo${grande?" lg":""}" src="${escH(u)}" alt="" loading="lazy">`;
  return grande?`<span class="emp-ini" style="--c:${colorDe(e)};--t:${textoSobre(colorDe(e))}" aria-hidden="true">${escH(iniciales(e.nombre))}</span>`:punto(colorDe(e));
}
/* reduce a 256 px (PNG si tiene transparencia, si no JPG) */
function reducirLogo(file){
  return new Promise((ok,ko)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      const k=Math.min(1,LOGOS.lado/Math.max(img.naturalWidth,img.naturalHeight));
      const w=Math.max(1,Math.round(img.naturalWidth*k)),h=Math.max(1,Math.round(img.naturalHeight*k));
      const c=document.createElement("canvas");c.width=w;c.height=h;const g=c.getContext("2d");g.drawImage(img,0,0,w,h);URL.revokeObjectURL(url);
      c.toBlob(b=>b?ok({blob:b,w,h}):ko(new Error("No se pudo procesar la imagen")),"image/png");
    };
    img.onerror=()=>{URL.revokeObjectURL(url);ko(new Error("El archivo no es una imagen válida (usa PNG, JPG o WEBP)"))};
    img.src=url;
  });
}
async function subirLogo(file){
  const e=empEditando;if(!e){aviso("Primero guarda la empresa; luego edítala para ponerle el logo.");return}
  if(!DB.v7){aviso("Para guardar logos ejecuta supabase_actualizacion_v7.sql en Supabase.");return}
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)){aviso("Usa una imagen PNG, JPG o WEBP (los SVG no se aceptan por seguridad).");return}
  if(file.size>10*1024*1024){aviso("La imagen pesa más de 10 MB.");return}
  const st=q("#feLogoEstado");st.textContent="Subiendo…";
  try{
    const {blob}=await reducirLogo(file);
    if(blob.size>LOGOS.max)throw new Error("El logo reducido sigue pesando más de 1 MB.");
    const path=`${e.ruc}-${Date.now()}.png`;
    const {error}=await sb.storage.from("logos").upload(path,blob,{contentType:"image/png",upsert:true});
    if(error)throw new Error(/bucket/i.test(error.message)?"Falta el espacio «logos» en Supabase: ejecuta supabase_actualizacion_v7.sql.":error.message);
    const {error:e2}=await sb.from("empresas").update({logo_path:path}).eq("ruc",e.ruc);
    if(e2)throw e2;
    if(e.logo)sb.storage.from("logos").remove([e.logo]).catch(()=>{});
    e.logo=path;await cargarLogos();renderLogoForm();renderTodoLogos();aviso("Logo guardado");
  }catch(err){st.textContent=mensajeError(err);aviso(mensajeError(err))}
}
async function quitarLogo(){
  const e=empEditando;if(!e||!e.logo)return;
  const {error}=await sb.from("empresas").update({logo_path:null}).eq("ruc",e.ruc);
  if(error){aviso(mensajeError(error));return}
  sb.storage.from("logos").remove([e.logo]).catch(()=>{});e.logo=null;delete LOGOS.url[e.ruc];renderLogoForm();renderTodoLogos();aviso("Logo quitado");
}
function renderLogoForm(){
  const w=q("#feLogoWrap");if(!w)return;
  w.hidden=!DB.v7;const e=empEditando;
  const pv=q("#feLogoVista");pv.innerHTML=e?marca(e,true):`<span class="emp-ini" style="--c:${q("#feColor").value};--t:${textoSobre(q("#feColor").value)}">${escH(iniciales(q("#feNombre").value))}</span>`;
  q("#feLogoQuitar").hidden=!(e&&e.logo);
  q("#feLogoEstado").textContent=!e?"Guarda la empresa y luego edítala para ponerle el logo.":e.logo?"Logo cargado. Se ve en el menú de empresas, la barra de arriba, los títulos y el Excel.":"Sin logo: se muestran sus iniciales con su color.";
  q("#feLogoBtn").classList.toggle("disabled",!e);q("#feLogo").disabled=!e;
}
function renderTodoLogos(){renderEmpresas();renderCtx();renderVencimientos();renderPanel();renderSunat();renderCompras();renderNotas();if(typeof renderConcar==="function")renderConcar()}
/* logo para el Excel (ExcelJS): PNG en base64 con su tamaño */
async function logoParaExcel(e){
  const u=e&&LOGOS.url[e.ruc];if(!u)return null;
  try{
    const b=await (await fetch(u)).blob();
    const data=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(b)});
    const dim=await new Promise(r=>{const i=new Image();i.onload=()=>r({w:i.naturalWidth,h:i.naturalHeight});i.onerror=()=>r(null);i.src=data});
    return dim?{data,...dim}:null;
  }catch(err){return null}
}

/* ---------- 2. Avisos por correo (función «avisar-correo» + Brevo) ---------- */
const CORREO={destino:"",activo:false,avisos:{sugerencia:true,respuesta:true,comentario:true,estado:false},avisado:false};
async function cargarCorreo(){
  if(!DB.v7)return;
  const {data,error}=await sb.from("correo_config").select("*").eq("id",1);
  if(error)return;
  const c=(data||[])[0];if(c)Object.assign(CORREO,{destino:c.destino||"",activo:!!c.activo,avisos:{...CORREO.avisos,...(c.avisos||{})}});
}
function avisarCorreo(tipo,id){
  if(!DB.v7||!CORREO.activo||!CORREO.destino||!CORREO.avisos[tipo]||!id)return;
  sb.functions.invoke("avisar-correo",{body:{tipo,id}}).then(({data,error})=>{
    if(!error&&data&&data.enviado)return;
    if(CORREO.avisado)return;CORREO.avisado=true;
    const st=error&&error.context&&error.context.status;
    aviso(st===404?"El aviso por correo no se envió: falta instalar la función «avisar-correo» en Supabase.":`El aviso por correo no se envió${data&&(data.error||data.motivo)?": "+(data.error||data.motivo):""}.`);
  }).catch(()=>{});
}
function renderCorreoCfg(){
  const box=q("#correoCard");if(!box)return;
  q("#correoV7").hidden=DB.v7;q("#correoForm").hidden=!DB.v7;if(!DB.v7)return;
  const ad=DB.admin;
  q("#correoDestino").value=CORREO.destino;q("#correoActivo").checked=CORREO.activo;
  for(const k of ["sugerencia","respuesta","comentario","estado"])q(`#correoAv_${k}`).checked=!!CORREO.avisos[k];
  qa("#correoForm input").forEach(i=>i.disabled=!ad);q("#correoGuardar").hidden=!ad;q("#correoProbar").disabled=!CORREO.destino;
  q("#correoNota").textContent=ad?"Los avisos se envían desde la función «avisar-correo» con tu cuenta de Brevo. El destino se guarda aquí; la clave de Brevo va en Supabase → Edge Functions → Secrets.":"Solo las administradoras pueden cambiar el correo y los avisos.";
}
async function guardarCorreo(ev){
  ev.preventDefault();if(!DB.admin)return;
  const d=q("#correoDestino").value.trim();
  if(d&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d)){aviso("Escribe un correo válido (ej.: diana@empresa.pe).");return}
  const avisos={};for(const k of ["sugerencia","respuesta","comentario","estado"])avisos[k]=q(`#correoAv_${k}`).checked;
  const cambios={destino:d,activo:q("#correoActivo").checked&&!!d,avisos};
  const {data,error}=await sb.from("correo_config").update(cambios).eq("id",1).select();
  if(error){aviso(mensajeError(error));return}
  if(!data||!data.length){aviso("No se guardó: solo las administradoras pueden cambiar los avisos por correo.");return}
  Object.assign(CORREO,cambios);CORREO.avisado=false;renderCorreoCfg();aviso(cambios.activo?"Avisos por correo activados":"Configuración de correo guardada (avisos apagados)");
}
async function probarCorreo(){
  const b=q("#correoProbar");b.disabled=true;b.textContent="Enviando…";
  try{
    const {data,error}=await sb.functions.invoke("avisar-correo",{body:{tipo:"probar"}});
    if(error){let det=null;try{det=error.context&&typeof error.context.json==="function"?await error.context.json():null}catch(e){}
      const st=error.context&&error.context.status;
      throw new Error(st===404?"La función «avisar-correo» todavía no está instalada en Supabase.":(det&&det.error)||error.message)}
    aviso(data.enviado?`Correo de prueba enviado a ${data.destino}. Revisa también la carpeta Spam.`:(data.motivo||"No se envió"));
  }catch(err){aviso("No se pudo enviar: "+err.message)}
  finally{b.textContent="Enviar correo de prueba";b.disabled=!CORREO.destino}
}

/* ---------- 3. Tipo de cambio SUNAT ----------
   Venta publicado por SUNAT para la fecha de emisión; si ese día no hay publicación, el del día inmediato
   anterior. Notas de crédito y débito: el de la fecha del comprobante que modifican. */
const TC={dias:new Map(),meses:new Set(),cargando:new Set(),vista:""};
const isoDe=t=>{const m=String(t||"").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:/^\d{4}-\d{2}-\d{2}$/.test(t||"")?t:""};
const dmyDe=iso=>iso?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:"";
async function asegurarTC(periodos){
  if(!DB.v7)return false;
  const faltan=[...new Set(periodos.filter(p=>/^\d{6}$/.test(p)))].filter(p=>!TC.meses.has(p)&&!TC.cargando.has(p));
  if(!faltan.length)return false;
  for(const p of faltan)TC.cargando.add(p);
  try{
    for(const p of faltan){
      /* se trae también el final del mes anterior (para los primeros días sin publicación) */
      const y=+p.slice(0,4),m=+p.slice(4);const ini=new Date(Date.UTC(y,m-1,1)-10*864e5).toISOString().slice(0,10),fin=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
      const {data,error}=await sb.from("tipo_cambio").select("*").gte("fecha",ini).lte("fecha",fin);
      if(error)throw error;
      for(const x of data||[])TC.dias.set(String(x.fecha).slice(0,10),{compra:+x.compra,venta:+x.venta,fuente:x.fuente||""});
      TC.meses.add(p);
    }
  }catch(err){if(esFaltaTabla(err))DB.v7=false}
  finally{for(const p of faltan)TC.cargando.delete(p)}
  return true;
}
/* tipo de cambio aplicable a una fecha (busca hasta 10 días atrás) */
function tcSunat(iso){
  if(!iso)return null;
  let d=new Date(iso+"T12:00:00Z");
  for(let i=0;i<=10;i++){const k=d.toISOString().slice(0,10);const x=TC.dias.get(k);if(x)return {...x,fecha:k};d=new Date(d.getTime()-864e5)}
  return null;
}
const mesTieneTC=iso=>{if(!iso)return false;const p=iso.slice(0,4)+iso.slice(5,7);if(!TC.meses.has(p))return false;for(const k of TC.dias.keys())if(k.startsWith(iso.slice(0,7)))return true;return false};
/* revisa el tipo de cambio de un comprobante en dólares; devuelve problemas de formato (grupo «tc») */
function revisarTC(f){
  const tc=+f.tc||0;if(!(tc>1.2))return [];
  const tipo=rcTipo(f.tipo),ref=/^(07|08)$/.test(tipo)&&f.fref?isoDe(f.fref):"",base=ref||isoDe(f.fecha);
  if(!base||!mesTieneTC(base))return [];
  const s=tcSunat(base);if(!s)return [];
  if(Math.abs(Math.round(tc*1000)-Math.round(s.venta*1000))<1)return [];
  return [{k:"fmt_tc",g:"tc",nivel:"bad",msg:`T.C. ${tc.toFixed(3)} en el registro; SUNAT ${s.venta.toFixed(3)} (venta del ${dmyDe(s.fecha)}${ref?", fecha del comprobante que modifica":""}${s.fecha!==base?`, último publicado antes del ${dmyDe(base)}`:""})`}];
}
/* periodos sin tipo de cambio cargado entre los comprobantes en dólares */
function mesesSinTC(filas){
  const out=new Set();for(const f of filas){if(!(+f.tc>1.2))continue;const iso=isoDe(f.fecha);if(iso&&!mesTieneTC(iso))out.add(iso.slice(0,4)+iso.slice(5,7))}
  return [...out].sort();
}
/* lectura tolerante del tipo de cambio pegado de la página de SUNAT o de un Excel/CSV */
function extraerTC(texto,anio,mes){
  const out=new Map(),poner=(y,m,d,c,v)=>{if(!(c>0.5&&c<50&&v>0.5&&v<50))return;const dt=new Date(Date.UTC(y,m-1,d));if(dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return;const k=dt.toISOString().slice(0,10);out.set(k,{fecha:k,compra:Math.round(c*1000)/1000,venta:Math.round(v*1000)/1000})};
  const t=String(texto||"");
  for(const m of t.matchAll(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})[^\d\n]{1,12}(\d+[.,]\d{3})[^\d\n]{1,12}(\d+[.,]\d{3})/g))poner(+m[3],+m[2],+m[1],+m[4].replace(",","."),+m[5].replace(",","."));
  if(!out.size&&anio&&mes){
    const plano=t.replace(/\s+/g," ");
    for(const m of plano.matchAll(/(?:^|\s)(\d{1,2})\s+(?:Compra\s*:?\s*)?(\d[.,]\d{3})\s+(?:Venta\s*:?\s*)?(\d[.,]\d{3})(?=\s|$)/gi))poner(anio,mes,+m[1],+m[2].replace(",","."),+m[3].replace(",","."));
  }
  return [...out.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha));
}
function renderTCcfg(){
  const card=q("#tcCard");if(!card)return;
  q("#tcV7").hidden=DB.v7;q("#tcCuerpo").hidden=!DB.v7;if(!DB.v7)return;
  const ad=DB.admin;q("#tcAdmin").hidden=!ad;q("#tcSoloLectura").hidden=ad;
  const v=q("#tcMes").value||"";const p=v.replace("-","");
  if(/^\d{6}$/.test(p)&&!TC.meses.has(p)&&DB.v7){if(!TC.cargando.has(p))asegurarTC([p]).then(()=>{if(TC.meses.has(p))renderTCcfg()});q("#tcTabla").innerHTML=`<tr class="empty-row"><td colspan="4">Cargando…</td></tr>`;return}
  const filas=[...TC.dias.entries()].filter(([k])=>k.startsWith(v)).sort((a,b)=>a[0].localeCompare(b[0]));
  q("#tcResumen").textContent=filas.length?`${filas.length} día(s) con tipo de cambio en ${perLabel(p).toLowerCase()}.`:`Sin tipo de cambio de ${perLabel(p).toLowerCase()} todavía.`;
  q("#tcTabla").innerHTML=filas.length?filas.map(([k,x])=>`<tr><td class="mono">${dmyDe(k)}</td><td class="num mono">${x.compra.toFixed(3)}</td><td class="num mono">${x.venta.toFixed(3)}</td><td class="note">${escH(x.fuente)}</td></tr>`).join(""):`<tr class="empty-row"><td colspan="4">${ad?"Usa «Traer de SUNAT» o pega el tipo de cambio del mes.":"La administradora aún no cargó este mes."}</td></tr>`;
}
async function guardarTC(lista,fuente){
  if(!lista.length){aviso("No encontré fechas con compra y venta en lo pegado.");return 0}
  const filas=lista.map(x=>({fecha:x.fecha,compra:x.compra,venta:x.venta,fuente}));
  const {data,error}=await sb.from("tipo_cambio").upsert(filas,{onConflict:"fecha"}).select();
  if(error){aviso(/row-level|permission/i.test(error.message)?"No se guardó: solo las administradoras pueden cargar el tipo de cambio.":mensajeError(error));return 0}
  if(!data||!data.length){aviso("No se guardó: solo las administradoras pueden cargar el tipo de cambio.");return 0}
  for(const x of lista)TC.dias.set(x.fecha,{compra:x.compra,venta:x.venta,fuente});
  for(const x of lista)TC.meses.add(x.fecha.slice(0,4)+x.fecha.slice(5,7));
  renderTCcfg();rcRecalcular();renderCompras();renderSunat();
  return lista.length;
}
async function traerTCsunat(){
  const v=q("#tcMes").value;if(!/^\d{4}-\d{2}$/.test(v)){aviso("Elige el mes");return}
  const b=q("#tcTraer");b.disabled=true;b.textContent="Consultando SUNAT…";
  try{
    const {data,error}=await sb.functions.invoke("tipo-cambio",{body:{anio:+v.slice(0,4),mes:+v.slice(5)}});
    if(error){const st=error.context&&error.context.status;throw new Error(st===404?"La función «tipo-cambio» todavía no está instalada en Supabase. Mientras tanto, pega el tipo de cambio abajo.":error.message)}
    if(!data.ok)throw new Error(data.error||"SUNAT no devolvió datos");
    const n=await guardarTC(data.datos,data.fuente||"SUNAT");if(n)aviso(`${n} día(s) de tipo de cambio guardados (${data.fuente})`);
  }catch(err){aviso(err.message);q("#tcPegar").focus()}
  finally{b.disabled=false;b.textContent="Traer de SUNAT"}
}
async function pegarTC(){
  const v=q("#tcMes").value;const t=q("#tcPegar").value;
  const lista=extraerTC(t,+v.slice(0,4),+v.slice(5));
  const n=await guardarTC(lista,"Pegado de SUNAT");if(n){q("#tcPegar").value="";aviso(`${n} día(s) de tipo de cambio guardados`)}
}
async function archivoTC(file){
  try{
    const wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true});
    const filas=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:""});
    const lineas=filas.map(r=>r.map(c=>c instanceof Date?`${p2(c.getUTCDate())}/${p2(c.getUTCMonth()+1)}/${c.getUTCFullYear()}`:typeof c==="number"?c.toFixed(3):String(c)).join(" | ")).join("\n");
    const n=await guardarTC(extraerTC(lineas),`Archivo ${file.name}`);if(n)aviso(`${n} día(s) de tipo de cambio guardados desde ${file.name}`);
  }catch(err){aviso("No se pudo leer el archivo: "+err.message)}
}

/* ---------- 4. Asientos para CONCAR ---------- */
/* Formato «Carga de comprobantes desde Excel» de CONCAR CB/SQL: columnas desde la B, fila 1 nombre del campo,
   fila 2 restricciones, fila 3 tamaño/formato y los asientos desde la fila 4. Si subes la plantilla de tu CONCAR,
   se usan sus columnas y su fila de inicio. */
const CONCAR_COLS=[["sub","Sub Diario","Código del subdiario (Tabla 02)","2 caracteres"],["num","Número de Comprobante","Los 2 primeros dígitos son el mes; los 4 siguientes, el correlativo","6 caracteres"],
  ["fecha","Fecha de Comprobante","Del mes del comprobante","dd/mm/aaaa"],["moneda","Código de Moneda","MN o US","2 caracteres"],["glosa","Glosa Principal","","40 caracteres"],
  ["tc","Tipo de Cambio","Solo si el tipo de conversión es C","Numérico 11,6"],["tconv","Tipo de Conversión","C = especial, M = compra, V = venta, F = según fecha","1 carácter"],
  ["flag","Flag de Conversión de Moneda","S = se convierte, N = no","1 carácter"],["ftc","Fecha Tipo de Cambio","Solo si el tipo de conversión es F","dd/mm/aaaa"],
  ["cuenta","Cuenta Contable","Debe existir en el plan de cuentas","Hasta 12 caracteres"],["anexo","Código de Anexo","Si la cuenta pide anexo","18 caracteres"],["cc","Código de Centro de Costo","Si la cuenta pide centro de costo","6 caracteres"],
  ["dh","Debe / Haber","D o H","1 carácter"],["imp","Importe Original","En la moneda del comprobante","Numérico 14,2"],["usd","Importe en Dólares","Solo si el flag es N","Numérico 14,2"],["pen","Importe en Soles","Solo si el flag es N","Numérico 14,2"],
  ["tdoc","Tipo de Documento","Tabla 06 (FT, BV, NA, ND, RH…)","2 caracteres"],["ndoc","Número de Documento","Serie-número","20 caracteres"],["fdoc","Fecha de Documento","","dd/mm/aaaa"],["fven","Fecha de Vencimiento","","dd/mm/aaaa"],
  ["area","Código de Área","","3 caracteres"],["glosad","Glosa Detalle","","30 caracteres"],["anexoaux","Código de Anexo Auxiliar","","18 caracteres"],["mpago","Medio de Pago","Tabla 1 SUNAT","3 caracteres"],
  ["tref","Tipo de Documento de Referencia","Notas de crédito y débito","2 caracteres"],["nref","Número de Documento Referencia","","20 caracteres"],["fref","Fecha Documento Referencia","","dd/mm/aaaa"],
  ["maq","Nro Máq. Registradora Tipo Doc. Ref.","","20 caracteres"],["bref","Base Imponible Documento Referencia","","Numérico 14,2"],["igvp","IGV Documento Provisión","","Numérico 14,2"],
  ["tmq","Tipo Referencia en estado MQ","","2 caracteres"],["serieq","Número Serie Caja Registradora","","15 caracteres"],["fop","Fecha de Operación","","dd/mm/aaaa"],["ttasa","Tipo de Tasa","","5 caracteres"],
  ["tasa","Tasa Detracción/Percepción","","Numérico 4,2"],["bdusd","Importe Base Detracción/Percepción Dólares","","Numérico 14,2"],["bdpen","Importe Base Detracción/Percepción Soles","","Numérico 14,2"],
  ["tcf","Tipo Cambio para 'F'","","Numérico 11,6"],["igvsc","Importe de IGV sin derecho crédito fiscal","","Numérico 14,2"],["tasaigv","Tasa IGV","Ingresar tasa de 0,10 y 18, únicos valores permitidos.","Numérico 14,2"]];
const CAMPO_DE_TITULO=t=>{t=nrm(t);
  const R=[["sub",/^SUB ?DIARIO/],["num",/NUMERO DE COMPROBANTE/],["fecha",/FECHA DE COMPROBANTE/],["moneda",/CODIGO DE MONEDA/],["glosa",/GLOSA PRINCIPAL/],["ftc",/FECHA TIPO DE CAMBIO/],["tcf",/TIPO CAMBIO PARA/],["tc",/^TIPO DE CAMBIO$/],
    ["tconv",/TIPO DE CONVERSION/],["flag",/FLAG DE CONVERSION/],["cuenta",/CUENTA CONTABLE/],["anexoaux",/ANEXO AUXILIAR/],["anexo",/CODIGO DE ANEXO/],["cc",/CENTRO DE COSTO/],["dh",/DEBE ?\/ ?HABER/],
    ["imp",/IMPORTE ORIGINAL/],["bdusd",/DETRACCION.*DOLARES|PERCEPCION.*DOLARES/],["bdpen",/DETRACCION.*SOLES|PERCEPCION.*SOLES/],["usd",/IMPORTE EN DOLARES/],["pen",/IMPORTE EN SOLES/],["tref",/TIPO DE DOCUMENTO (DE )?REFERENCIA/],["nref",/NUMERO DE DOCUMENTO (DE )?REFERENCIA/],
    ["fref",/FECHA (DE )?DOCUMENTO (DE )?REFERENCIA/],["maq",/MAQ.*REGISTRADORA/],["bref",/BASE IMPONIBLE DOCUMENTO/],["igvp",/IGV DOCUMENTO PROVISION/],["tmq",/ESTADO MQ/],["serieq",/SERIE CAJA/],
    ["fop",/FECHA DE OPERACION/],["ttasa",/TIPO DE TASA/],["tasaigv",/^TASA IGV/],["tasa",/^TASA/],["igvsc",/SIN DERECHO/],["tdoc",/^TIPO DE DOCUMENTO$/],["ndoc",/^NUMERO DE DOCUMENTO$/],["fdoc",/^FECHA DE DOCUMENTO$/],["fven",/FECHA DE VENCIMIENTO/],
    ["area",/CODIGO DE AREA/],["glosad",/GLOSA DETALLE/],["mpago",/MEDIO DE PAGO/]];
  for(const [k,re] of R)if(re.test(t))return k;return null};
/* cuentas sugeridas del PCGE (se cambian en «Cuentas de la empresa») */
const CTA_DEF={
  "general|sub_ventas":"05","general|sub_compras":"11","general|sub_planilla":"35","general|sub_bancos":"21","general|centro_costo":"",
  "general|tdoc:01":"FT","general|tdoc:02":"RH","general|tdoc:03":"BV","general|tdoc:07":"NA","general|tdoc:08":"ND","general|tdoc:12":"TK","general|tdoc:14":"RC","general|tdoc:50":"DU","general|tdoc:91":"ND",
  "ventas|cliente":"1212","ventas|igv":"40111","ventas|ingreso":"7041",
  "compras|proveedor":"4212","compras|honorarios":"4241","compras|igv":"40111","compras|gasto":"6599",
  "planilla|neto":"4111","planilla|ingreso":"6211","planilla|0201":"6221","planilla|0115":"6215","planilla|0118":"6215","planilla|0406":"6214","planilla|0407":"6214","planilla|0312":"6214","planilla|0313":"6214",
  "planilla|0904":"6291","planilla|0909":"6221","planilla|0605":"40173","planilla|0607":"40321","planilla|0601":"4171","planilla|0606":"4171","planilla|0608":"4171","planilla|0602":"4039",
  "planilla|07":"1412","planilla|06":"4171","planilla|0804":"6271>40311","planilla|08":"6271>4031",
  "ventas|icbper":"40189","planilla|sueldo_oficina":"6211","planilla|sueldo_operativa":"6211","planilla|vac_pagada":"4115","planilla|grati_pagada":"4114","planilla|cts_pagada":"4151","planilla|afp":"4171",
  "planilla|prov_grati":"6214","planilla|prov_grati_h":"4114","planilla|prov_cts":"6291","planilla|prov_cts_h":"4151","planilla|prov_vac":"6215","planilla|prov_vac_h":"4115","planilla|0811":"6271>4031",
  "bancos|banco":"1041","bancos|anexo_banco":"","bancos|palabra:ITF":"6412","bancos|palabra:COMISION":"6391","bancos|palabra:MANTENIMIENTO":"6391","bancos|palabra:PORTES":"6391"
};
const CTA={porRuc:{},plantilla:{}};
const ctaKey=(g,c)=>`${g}|${c}`;
async function cargarCuentas(){
  if(!DB.v7)return;
  try{
    const filas=await traerTodo("cuentas_concar","*","id");CTA.porRuc={};
    for(const r of filas){(CTA.porRuc[r.ruc_empresa]=CTA.porRuc[r.ruc_empresa]||{})[ctaKey(r.grupo,r.clave)]={cuenta:r.cuenta,haber:r.cuenta_haber,valor:r.valor}}
  }catch(err){if(esFaltaTabla(err))DB.v7=false;else throw err}
}
/* cuenta configurada → sugerida; marca si se usó la sugerida */
function cta(ruc,g,c,usadas){
  const x=(CTA.porRuc[ruc]||{})[ctaKey(g,c)];
  if(x&&(x.cuenta||x.valor))return x.cuenta||x.valor;
  const d=CTA_DEF[ctaKey(g,c)];if(d!=null&&usadas)usadas.add(ctaKey(g,c));return d;
}
const ctaConf=(ruc,g,c)=>{const x=(CTA.porRuc[ruc]||{})[ctaKey(g,c)];return x?(x.cuenta||x.valor||""):""};
const reglas=(ruc,g,pref)=>Object.entries(CTA.porRuc[ruc]||{}).filter(([k])=>k.startsWith(g+"|"+pref)).map(([k,x])=>({clave:k.slice(g.length+1),cuenta:x.cuenta,haber:x.haber,valor:x.valor}));
async function guardarCuentas(ruc,lista){
  if(!DB.v7){aviso("Para guardar las cuentas ejecuta supabase_actualizacion_v7.sql en Supabase.");return false}
  const filas=lista.map(x=>({ruc_empresa:ruc,grupo:x.grupo,clave:x.clave,cuenta:String(x.cuenta||"").trim(),cuenta_haber:String(x.haber||"").trim(),valor:String(x.valor||"").trim(),usuario_email:DB.user.email}));
  const prev=CTA.porRuc[ruc]||{};
  const vacias=filas.filter(f=>!f.cuenta&&!f.cuenta_haber&&!f.valor&&prev[ctaKey(f.grupo,f.clave)]),llenas=filas.filter(f=>f.cuenta||f.cuenta_haber||f.valor);
  if(llenas.length){const {error}=await sb.from("cuentas_concar").upsert(llenas,{onConflict:"ruc_empresa,grupo,clave"});if(error){aviso(mensajeError(error));return false}}
  for(const f of vacias){await sb.from("cuentas_concar").delete().eq("ruc_empresa",ruc).eq("grupo",f.grupo).eq("clave",f.clave)}
  const m=(CTA.porRuc[ruc]=CTA.porRuc[ruc]||{});
  for(const f of llenas)m[ctaKey(f.grupo,f.clave)]={cuenta:f.cuenta,haber:f.cuenta_haber,valor:f.valor};
  for(const f of vacias)delete m[ctaKey(f.grupo,f.clave)];
  return true;
}
const CON={tab:"ventas",ruc:"",periodo:"",manual:{},bancos:null,pendientes:[],res:null,num:1,porTrab:true,docs:{},origen:{},plSub:"planilla",numBbss:2,revisado:{},ccEdit:{},leyendo:null,planBuscar:"",ccLista:null};
const r2c=n=>Math.round((+n||0)*100)/100;
const ultimoDia=p=>{const y=+p.slice(0,4),m=+p.slice(4);return `${p2(new Date(Date.UTC(y,m,0)).getUTCDate())}/${p2(m)}/${y}`};
const mesDe=f=>{const m=String(f||"").match(/^\d{2}\/(\d{2})\/(\d{4})$/);return m?m[2]+m[1]:""};
/* una línea de asiento */
function lineaC(o){return {sub:"",num:"",fecha:"",moneda:"MN",glosa:"",tc:"",tconv:"V",flag:"S",cuenta:"",anexo:"",cc:"",dh:"D",imp:0,tdoc:"",ndoc:"",fdoc:"",fven:"",glosad:"",tref:"",nref:"",fref:"",...o}}
const ANEXO_RE=/^(12|13|14|16|17|38|41|42|43|44|45|46|47)/;
/* ---- Bancos: extracto en Excel/CSV ---- */
function leerExtracto(wb,fname){
  const ws=wb.Sheets[wb.SheetNames[0]];const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
  let h=-1,col={};
  for(let i=0;i<Math.min(aoa.length,40);i++){
    const L=(aoa[i]||[]).map(nrm);const fi=L.findIndex(t=>/^(FECHA|F\. ?OPERACION|FECHA DE OPERACION|FECHA OPERACION|FEC\. ?OPERACION)/.test(t));
    const mi=L.findIndex(t=>/^(MONTO|IMPORTE)/.test(t)),ci=L.findIndex(t=>/^(CARGO|CARGOS|DEBITO|RETIRO)/.test(t)),ai=L.findIndex(t=>/^(ABONO|ABONOS|CREDITO|DEPOSITO)/.test(t));
    if(fi>=0&&(mi>=0||(ci>=0&&ai>=0))){h=i;col={fecha:fi,monto:mi,cargo:ci,abono:ai,desc:L.findIndex(t=>/DESCRIPCION|CONCEPTO|GLOSA|DETALLE|MOVIMIENTO/.test(t))};col.op=L.findIndex((t,k)=>k!==col.desc&&k!==fi&&!/FECHA/.test(t)&&/(NRO|N[º°.]|NUMERO|NUM\b).*(OPERACION|OPER\b|OP\b|DOC)|REFERENCIA|^OPERACION$|^N[º°] ?OPERACION/.test(t));break}
  }
  if(h<0)throw new Error("No encontré las columnas del extracto: debe tener «Fecha» y «Monto/Importe» o «Cargo» y «Abono».");
  const movs=[];
  for(let i=h+1;i<aoa.length;i++){
    const r=aoa[i]||[];const fecha=fechaTxt(r[col.fecha]);if(!fecha)continue;
    let monto=col.monto>=0?numVal(r[col.monto]):numVal(r[col.abono])-Math.abs(numVal(r[col.cargo]));
    if(col.monto>=0&&col.cargo>=0&&col.abono<0&&numVal(r[col.cargo]))monto=-Math.abs(numVal(r[col.cargo]));
    monto=r2c(monto);if(!monto)continue;
    movs.push({id:`M${i+1}`,fila:i+1,fecha,desc:col.desc>=0?String(r[col.desc]??"").replace(/\s+/g," ").trim():"",op:col.op>=0?String(r[col.op]??"").trim():"",monto});
  }
  if(!movs.length)throw new Error("El extracto no tiene movimientos con fecha e importe.");
  return {archivo:fname,movs};
}
function docsParaBancos(ruc,periodo){
  const out=[];
  if(VAL.ruc===ruc)for(const f of VAL.libros.ventas)out.push({libro:"ventas",tipo:f.tipo,serie:f.serie,numero:f.numero,doc:f.doc,nombre:f.nombre,total:Math.abs(+f.total||0),fecha:f.fecha,tc:f.tc});
  for(const f of comprasPara(ruc,periodo))out.push({libro:"compras",tipo:f.tipo,serie:f.serie,numero:f.numero,doc:f.doc,nombre:f.nombre,total:Math.abs(+f.total||0),fecha:f.fecha,tc:f.tc});
  for(const f of CON.pendientes)if(!out.some(o=>o.libro===f.libro&&o.serie===f.serie&&String(o.numero)===String(f.numero)&&o.doc===f.doc))out.push(f);
  return out.filter(d=>d.total&&!(+d.tc>1.2)&&!/^07$/.test(d.tipo));
}
function conciliar(ruc,periodo){
  const B=CON.bancos;if(!B)return [];
  const docs=docsParaBancos(ruc,periodo).map((d,i)=>({...d,i,usado:false}));
  const palabras=reglas(ruc,"bancos","palabra:").map(r=>({p:nrm(r.clave.slice(7)),cuenta:r.cuenta}));
  const def=Object.entries(CTA_DEF).filter(([k])=>k.startsWith("bancos|palabra:")).map(([k,v])=>({p:nrm(k.slice(15)),cuenta:v}));
  const reglasP=[...palabras,...def.filter(d=>!palabras.some(p=>p.p===d.p))];
  return B.movs.map(m=>{
    const man=CON.manual["B|"+m.id];const abono=m.monto>0,imp=Math.abs(m.monto),dt=nrm(m.desc+" "+m.op);
    if(man&&man.cuenta)return {...m,tipo:"manual",cuenta:man.cuenta,anexo:man.anexo||"",nota:"Cuenta elegida aquí"};
    if(man&&man.doc!=null){const d=docs[man.doc];if(d){d.usado=true;return {...m,tipo:"doc",docRef:d,cuenta:"",nota:`${abono?"Cobranza":"Pago"} ${d.serie}-${d.numero} (elegido aquí)`}}}
    const cand=docs.filter(d=>!d.usado&&(abono?d.libro==="ventas":d.libro==="compras")).map(d=>{
      const tot=d.total;let ajuste="";
      if(Math.abs(tot-imp)<=0.01)ajuste="";else{const v=[[0.12,"detracción 12 %"],[0.10,"detracción 10 %"],[0.04,"detracción 4 %"],[0.03,"retención 3 %"]].find(([p])=>Math.abs(r2c(tot*(1-p))-imp)<=0.05);if(!v)return null;ajuste=v[1]}
      let s=ajuste?1:3;const num=String(d.numero).replace(/^0+/,"");if(num.length>=3&&dt.includes(num))s+=4;if(d.doc&&dt.includes(String(d.doc)))s+=4;const w=nrm(d.nombre).split(" ").find(x=>x.length>=4);if(w&&dt.includes(w))s+=2;
      return {d,ajuste,s};
    }).filter(Boolean).sort((a,b)=>b.s-a.s);
    if(cand.length&&(cand.length===1||cand[0].s>cand[1].s)){const c=cand[0];c.d.usado=true;return {...m,tipo:"doc",docRef:c.d,cuenta:"",nota:`${abono?"Cobranza":"Pago"} ${c.d.serie}-${c.d.numero}${c.ajuste?` (${c.ajuste})`:""}`,candidatos:cand.map(x=>x.d.i)}}
    const pr=reglasP.find(r=>r.p&&dt.includes(r.p));
    if(pr)return {...m,tipo:"regla",cuenta:pr.cuenta,anexo:"",nota:`Palabra «${pr.p}»`};
    return {...m,tipo:cand.length?"varios":"sin",cuenta:"",nota:cand.length?`${cand.length} comprobantes posibles: elige uno`:"Sin contrapartida: elige la cuenta",candidatos:cand.map(x=>x.d.i),docs};
  });
}
function asientosBancos(ruc,periodo,usadas,avisos){
  const movs=conciliar(ruc,periodo);CON.movs=movs;if(!movs.length)return [];
  const sub=cta(ruc,"general","sub_bancos",usadas),banco=cta(ruc,"bancos","banco",usadas),anexoB=ctaConf(ruc,"bancos","anexo_banco");
  const out=[];let n=CON.num;
  for(const m of movs){
    if(m.tipo==="sin"||m.tipo==="varios"){continue}
    const abono=m.monto>0,imp=Math.abs(m.monto);const d=m.docRef;
    const contra=d?{cuenta:d.libro==="ventas"?cta(ruc,"ventas","cliente",usadas):(rcTipo(d.tipo)==="02"?cta(ruc,"compras","honorarios",usadas):cta(ruc,"compras","proveedor",usadas)),anexo:String(d.doc||"").replace(/\D/g,""),tdoc:cta(ruc,"general","tdoc:"+rcTipo(d.tipo),usadas)||"OT",ndoc:`${d.serie}-${d.numero}`,fdoc:d.fecha}:{cuenta:m.cuenta,anexo:m.anexo||"",tdoc:"",ndoc:m.op||"",fdoc:m.fecha};
    const num=(mesDe(m.fecha)||periodo).slice(4)+String(n++).padStart(4,"0");
    const comun={sub,num,fecha:m.fecha,glosa:(d?`${abono?"COBRANZA":"PAGO"} ${d.serie}-${d.numero} ${d.nombre||""}`:m.desc||"MOVIMIENTO BANCARIO").slice(0,40),fven:m.fecha,glosad:(d?d.nombre:m.desc||"").slice(0,30)};
    out.push({clave:"B|"+m.id,doc:`${m.fecha} ${m.op||""}`.trim(),nombre:m.desc,lineas:[
      lineaC({...comun,cuenta:abono?banco:contra.cuenta,anexo:abono?anexoB:contra.anexo,dh:"D",imp,tdoc:abono?"":contra.tdoc,ndoc:abono?m.op:contra.ndoc,fdoc:abono?m.fecha:contra.fdoc}),
      lineaC({...comun,cuenta:abono?contra.cuenta:banco,anexo:abono?contra.anexo:anexoB,dh:"H",imp,tdoc:abono?contra.tdoc:"",ndoc:abono?contra.ndoc:m.op,fdoc:abono?contra.fdoc:m.fecha})]});
  }
  const sin=movs.filter(m=>m.tipo==="sin"||m.tipo==="varios").length;
  if(sin)avisos.push(`${sin} movimiento(s) sin contrapartida: elige la cuenta o el comprobante en la tabla de abajo; mientras tanto no se incluyen en el Excel.`);
  return out;
}
/* revisión: cuadre, cuentas y anexos */
/* ---- Excel para CONCAR ---- */
function plantillaConcar(ruc){
  const x=(CTA.porRuc[ruc]||{})["general|plantilla"]||CTA.plantilla[ruc];
  if(x&&x.valor){try{return JSON.parse(x.valor)}catch(e){}}
  return null;
}
function leerPlantillaConcar(wb){
  for(const n of wb.SheetNames){
    const aoa=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:false,defval:""});
    for(let i=0;i<Math.min(aoa.length,15);i++){
      const r=aoa[i]||[];const j=r.findIndex(v=>/^SUB ?DIARIO$/.test(nrm(v)));if(j<0)continue;
      const cols=[];r.forEach((v,c)=>{const k=CAMPO_DE_TITULO(v);if(String(v).trim())cols.push({c,titulo:String(v).trim(),campo:k})});
      let ini=i+1;while(ini<i+8&&ini<aoa.length&&String((aoa[ini]||[])[j]||"").trim()&&!/^\d{1,4}$/.test(String((aoa[ini]||[])[j]).trim()))ini++;
      return {hoja:n,filaTitulos:i,filaDatos:ini,cabecera:aoa.slice(0,ini).map(f=>f.map(v=>String(v??""))),cols,sinCampo:cols.filter(x=>!x.campo).map(x=>x.titulo)};
    }
  }
  throw new Error("No encontré la fila de títulos con «Sub Diario» en la plantilla.");
}
function excelConcar(etiqueta){
  const R=CON.res;if(!R||!R.asientos.length){aviso("No hay asientos para descargar");return}
  if(R.errores.length){aviso(`Corrige primero ${R.errores.length} error(es): ${R.errores[0]}`);return}
  const P=plantillaConcar(R.ruc);
  let aoa,cols;
  if(P){aoa=P.cabecera.map(f=>f.slice());cols=P.cols.filter(x=>x.campo).map(x=>({c:x.c,campo:x.campo}))}
  else{
    aoa=[["Campo",...CONCAR_COLS.map(c=>c[1])],["Restricciones",...CONCAR_COLS.map(c=>c[2])],["Tamaño / Formato",...CONCAR_COLS.map(c=>c[3])]];
    cols=CONCAR_COLS.map((c,i)=>({c:i+1,campo:c[0]}));
  }
  const fechaCampos=new Set(["fecha","ftc","fdoc","fven","fref","fop"]),numCampos=new Set(["tc","imp","usd","pen","bref","igvp","tasa","bdusd","bdpen","tcf","igvsc","tasaigv"]);
  const inicio=aoa.length;
  for(const a of R.asientos)for(const l of a.lineas){
    const fila=[];for(const {c,campo} of cols){let v=l[campo];if(v==null||v==="")continue;
      if(fechaCampos.has(campo)){const iso=isoDe(v);v=iso?{t:"n",v:(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))-Date.UTC(1899,11,30))/864e5,z:"dd/mm/yyyy"}:v}
      else if(numCampos.has(campo))v=+v;else v=String(v);
      fila[c]=v}
    aoa.push(fila);
  }
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  const rg=XLSX.utils.decode_range(ws["!ref"]);
  ws["!cols"]=Array.from({length:rg.e.c+1},(_,i)=>({wch:i===0?14:16}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,(P&&P.hoja)||"Hoja1");
  const e=DB.empresas.find(x=>x.ruc===R.ruc);
  const out=XLSX.write(wb,{type:"array",bookType:"xlsx"});
  descargar(new Blob([out],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),`CONCAR_${etiqueta||CON.tab.toUpperCase()}_${nombreArchivo(e?e.nombre:R.ruc)}_${R.periodo}.xlsx`);
}
/* ---- Pantalla ---- */
const CON_TABS={ventas:"Ventas",compras:"Compras",planilla:"Planilla",bancos:"Bancos (conciliación)",plan:"Plan de cuentas",reglas:"Reglas por descripción",cc:"Centros de costo",cuentas:"Cuentas de la empresa",plantilla:"Plantilla de CONCAR"};
const CFG_GENERAL=[["sub_ventas","Subdiario de ventas"],["sub_compras","Subdiario de compras"],["sub_planilla","Subdiario de planilla"],["sub_bancos","Subdiario de bancos"],["centro_costo","Centro de costo (opcional)"]];
const CFG_TDOC=[["01","Factura"],["03","Boleta"],["07","Nota de crédito"],["08","Nota de débito"],["02","Recibo por honorarios"],["12","Ticket"],["14","Servicios públicos"],["50","DUA"]];
const CFG_VENTAS=[["cliente","Clientes (por cobrar)"],["igv","IGV"],["ingreso","Ingresos (ventas)"]];
const CFG_COMPRAS=[["proveedor","Proveedores (por pagar)"],["honorarios","Honorarios por pagar (recibos 02)"],["igv","IGV (crédito fiscal)"],["gasto","Gasto por defecto"]];
const CFG_BANCOS=[["banco","Cuenta del banco"],["anexo_banco","Anexo del banco (opcional)"]];
const PLAME_NOMBRE=c=>{try{const t=ENGINE&&ENGINE.catalogoBase?ENGINE.catalogoBase().concepto:[];const x=t.find(z=>z[0]===c);return x?" "+String(x[1]).replace(/^\d{4}\s*/,"").slice(0,24).toLowerCase():""}catch(e){return ""}};
function renderPlantillaCfg(ruc){
  const P=plantillaConcar(ruc);const box=q("#concarPlantillaInfo");
  box.innerHTML=P?`<p>Plantilla guardada: hoja «${escH(P.hoja)}», títulos en la fila ${P.filaTitulos+1}, asientos desde la fila ${P.filaDatos+1}. Columnas reconocidas: <b>${P.cols.filter(x=>x.campo).length}</b>${P.sinCampo.length?` · sin reconocer (quedan vacías): ${P.sinCampo.map(escH).join(", ")}`:""}.</p>
    <div class="scroll"><table class="cfg-tbl"><thead><tr><th>Columna</th><th>Título en tu plantilla</th><th>Dato que se llena</th></tr></thead><tbody>${P.cols.map(x=>`<tr><td class="mono">${XLSX.utils.encode_col(x.c)}</td><td>${escH(x.titulo)}</td><td>${x.campo?escH((CONCAR_COLS.find(c=>c[0]===x.campo)||[])[1]||x.campo):'<span class="note">— vacía —</span>'}</td></tr>`).join("")}</tbody></table></div>
    <button type="button" class="btn ghost sm" id="concarPlantillaQuitar">Volver al formato estándar</button>`
    :`<p class="note">Sin plantilla propia: se usa el formato estándar de CONCAR CB/SQL (columnas desde la B, títulos en la fila 1, restricciones en la 2, formato en la 3 y asientos desde la fila 4).</p>`;
}
async function subirPlantillaConcar(file){
  const {ruc}=concarEmpresa();if(!/^\d{11}$/.test(ruc)){aviso("Elige primero la empresa en la barra de arriba");return}
  try{
    const wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true});
    const P=leerPlantillaConcar(wb);P.archivo=file.name;
    if(!P.cols.some(x=>x.campo==="cuenta")||!P.cols.some(x=>x.campo==="dh"))throw new Error("La plantilla no tiene las columnas «Cuenta Contable» y «Debe / Haber».");
    const ok=DB.v7?await guardarCuentas(ruc,[{grupo:"general",clave:"plantilla",valor:JSON.stringify(P)}]):false;
    if(!ok)CTA.plantilla[ruc]={valor:JSON.stringify(P)};
    aviso(`Plantilla reconocida: ${P.cols.filter(x=>x.campo).length} columnas${ok?" (guardada para esta empresa)":" (solo en esta pestaña)"}`);renderConcar();
  }catch(err){aviso(err.message)}
}
async function leerPendientes(files){
  const out=[];
  for(const file of files){try{const wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true});const {res}=leerRegistros(wb,file.name);
    for(const l of ["ventas","compras"])for(const f of res[l])out.push({libro:l,tipo:f.tipo,serie:f.serie,numero:f.numero,doc:f.doc,nombre:f.nombre,total:Math.abs(+f.total||0),fecha:f.fecha,tc:f.tc})}catch(err){aviso(`${file.name}: no se pudo leer`)}}
  CON.pendientes=out;aviso(`${out.length} comprobante(s) pendientes cargados para emparejar`);renderConcar();
}
function enlazarV9(){
  /* logos */
  q("#feLogo").addEventListener("change",e=>{const f=e.target.files[0];if(f)subirLogo(f);e.target.value=""});
  q("#feLogoQuitar").addEventListener("click",quitarLogo);
  /* correo */
  q("#correoForm").addEventListener("submit",guardarCorreo);q("#correoProbar").addEventListener("click",probarCorreo);
  /* tipo de cambio */
  q("#tcMes").addEventListener("change",renderTCcfg);q("#tcTraer").addEventListener("click",traerTCsunat);q("#tcGuardarPegado").addEventListener("click",pegarTC);
  q("#tcArchivo").addEventListener("change",e=>{const f=e.target.files[0];if(f)archivoTC(f);e.target.value=""});
  /* comentarios y sugerencias */
  q("#notasTabs").addEventListener("click",e=>{const b=e.target.closest("button[data-ntab]");if(b){NOTAS.tab=b.dataset.ntab;renderNotasTab()}});
  /* CONCAR */
  const sec=q("#sec-concar");
  sec.addEventListener("click",e=>{
    const t=e.target.closest("[data-ctab]");if(t){CON.tab=t.dataset.ctab;renderConcar();return}
    if(e.target.closest("#concarDescargar")){excelConcarV92();return}
    if(e.target.closest("#cfgGuardar")){guardarCuentasForm();return}
    const d=e.target.closest("[data-cfgdel]");if(d){const [g,...k]=d.dataset.cfgdel.split("|");const {ruc}=concarEmpresa();guardarCuentas(ruc,[{grupo:g,clave:k.join("|"),cuenta:""}]).then(ok=>{if(ok)renderConcar()});return}
    if(e.target.closest("#cfgNuevoProv")){const r=q("#cfgNuevoRuc").value.replace(/\D/g,""),c=q("#cfgNuevoCta").value.trim();if(!/^\d{8,11}$/.test(r)||!/^\d{2,12}$/.test(c)){aviso("Escribe el RUC y la cuenta");return}const {ruc}=concarEmpresa();guardarCuentas(ruc,[(q("#cfgNuevoLibro")&&q("#cfgNuevoLibro").value==="ventas")?{grupo:"ventas",clave:"cli:"+r,cuenta:c}:{grupo:"compras",clave:"prov:"+r,cuenta:c}]).then(ok=>{if(ok){aviso("Regla agregada");renderConcar()}});return}
    if(e.target.closest("#cfgNuevaPalBtn")){const w=nrm(q("#cfgNuevaPal").value),c=q("#cfgNuevaPalCta").value.trim();if(!w||!/^\d{2,12}$/.test(c)){aviso("Escribe la palabra y la cuenta");return}const {ruc}=concarEmpresa();guardarCuentas(ruc,[{grupo:"bancos",clave:"palabra:"+w.slice(0,40),cuenta:c}]).then(ok=>{if(ok){aviso("Palabra agregada");renderConcar()}});return}
    if(e.target.closest("#concarPlantillaQuitar")){const {ruc}=concarEmpresa();delete CTA.plantilla[ruc];guardarCuentas(ruc,[{grupo:"general",clave:"plantilla",valor:""}]).then(()=>renderConcar());return}
  });
  sec.addEventListener("change",e=>{
    const g=e.target.closest("[data-cgasto]");
    if(g){cambiarCuentaAsiento(g);return}
    const mc=e.target.closest("[data-cmcta]");if(mc){const id=mc.dataset.cmcta;const m=(CON.manual["B|"+id]=CON.manual["B|"+id]||{});m.cuenta=mc.value.trim();delete m.doc;renderConcar();return}
    const ma=e.target.closest("[data-cmanx]");if(ma){const id=ma.dataset.cmanx;const m=(CON.manual["B|"+id]=CON.manual["B|"+id]||{});m.anexo=ma.value.trim();renderConcar();return}
    const md=e.target.closest("[data-cmdoc]");if(md){const id=md.dataset.cmdoc;CON.manual["B|"+id]=md.value===""?{}:{doc:+md.value};renderConcar();return}
    if(e.target.id==="cfgPorTrab"){CON.porTrab=e.target.checked;return}
    if(e.target.id==="concarNum"){const v=Math.max(1,Math.min(9999,+e.target.value||1));if(CON.tab==="planilla"&&CON.plSub==="bbss")CON.numBbss=v;else CON.num=v;renderConcar();return}
  });
  q("#concarBanco").addEventListener("change",async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
    try{const wb=XLSX.read(new Uint8Array(await f.arrayBuffer()),{type:"array",cellDates:true});CON.bancos=leerExtracto(wb,f.name);CON.manual={};aviso(`Extracto: ${CON.bancos.movs.length} movimiento(s)`)}catch(err){aviso(err.message)}renderConcar()});
  q("#concarPend").addEventListener("change",e=>{const fs=[...e.target.files];e.target.value="";if(fs.length)leerPendientes(fs)});
  q("#concarPlantilla").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)subirPlantillaConcar(f)});
}
function renderNotasTab(){
  const t=NOTAS.tab||"periodo";
  qa("#notasTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ntab===t)));
  q("#notasVistaPeriodo").hidden=t!=="periodo";q("#notasVistaPagina").hidden=t!=="pagina";q("#notasSelector").hidden=t!=="pagina"?false:true;
  if(t==="pagina")renderSugerencias();else renderNotas();
  renderCtx();
}
async function cargarV9(){
  try{
    const {error}=await sb.from("correo_config").select("id").eq("id",1);
    if(error)throw error;DB.v7=true;
  }catch(err){if(esFaltaTabla(err)){DB.v7=false;return}throw err}
  await Promise.all([cargarCorreo(),cargarCuentas(),cargarLogos()]);
}

/* =====================================================================
   9c. Versión 9.1: reconsulta de lo corregido, pistas del error, formato de
       ventas, conteo por archivo y mantenimiento (pausa, espacio, limpieza)
   ===================================================================== */

/* ---------- 1. Respuestas de SUNAT guardadas: solo valen con la misma fecha e importe ----------
   SUNAT busca el comprobante con RUC, tipo, serie, número, fecha e importe. La respuesta se guarda
   por RUC + tipo + serie + número; si después se corrige la fecha o el importe, hay que volver a consultar. */
const r2=v=>Math.round((+v||0)*100)/100;
function cpeVigente(g,f){
  if(!g||!f)return g||null;
  if(g.fecha&&f.fecha&&g.fecha!==f.fecha)return null;
  if(g.monto!=null&&g.monto!==""&&f.total!=null&&Math.abs(r2(Math.abs(+g.monto))-r2(Math.abs(+f.total)))>0.005)return null;
  return g;
}
/* si el mismo comprobante está dos veces en el archivo con distinta fecha o importe, vale la respuesta del que coincide (el otro se marca como repetido) */
function cpeVigenteEn(g0,f,lista,apiDe){const g=cpeVigente(g0,apiDe(f));if(g||!g0)return g;const c=paraSunat(apiDe(f)).clave;return (lista||[]).some(x=>x!==f&&paraSunat(apiDe(x)).clave===c&&cpeVigente(g0,apiDe(x)))?g0:null}
const cpeNoExiste=g=>!!g&&g.resultado==="observado"&&String(g.estadoCp)==="0";
/* «no existe» sin causa encontrada: se vuelve a consultar en cada validación (si ya se sabe la causa, primero hay que corregir el registro) */
const cpeReintentar=g=>cpeNoExiste(g)&&!g.pista;
/* la pista encontrada se guarda dentro de «observaciones» con una marca, sin cambiar la tabla */
const PISTA_PFX="PISTA: ",PISTA_OK="PISTA_BUSCADA";
function obsLeer(arr){const o={observaciones:[],pista:"",pistaBuscada:false};for(const s of arr||[]){const t=String(s);if(t.startsWith(PISTA_PFX))o.pista=t.slice(PISTA_PFX.length);else if(t===PISTA_OK)o.pistaBuscada=true;else o.observaciones.push(t)}return o}
function obsGuardar(v){return [...(v.observaciones||[]),...(v.pista?[PISTA_PFX+v.pista]:[]),...(v.pistaBuscada?[PISTA_OK]:[])]}
function cpeDeFila(x){const o=obsLeer(x.observaciones);return {resultado:x.resultado,detalle:x.detalle,estadoCp:x.estado_cp,estadoRuc:x.estado_ruc,condDomiRuc:x.cond_domicilio,
  observaciones:o.observaciones,pista:o.pista,pistaBuscada:o.pistaBuscada,validadoEn:x.validado_en,fecha:x.fecha_emision||"",monto:x.monto==null?null:+x.monto}}
/* resultado nuevo de SUNAT → entrada en memoria; conserva la pista si la consulta es la misma */
function cpeNuevo(x,f,consultadoEn){
  const c=clasificar(x),prev=DB.validaciones.get(x.id);
  const v={...c,estadoCp:x.estadoCp??null,estadoRuc:x.estadoRuc??null,condDomiRuc:x.condDomiRuc??null,observaciones:x.observaciones||[],validadoEn:consultadoEn||new Date().toISOString(),
    fecha:f.fecha||"",monto:r2(Math.abs(+f.total||0)),pista:"",pistaBuscada:false};
  if(cpeNoExiste(v)&&cpeNoExiste(prev)&&prev.pistaBuscada&&cpeVigente(prev,f)){v.pista=prev.pista||"";v.pistaBuscada=true}
  return v;
}

/* ---------- 2. Pistas: si SUNAT dice «no existe», se prueba cambiando un dato a la vez ----------
   Otro tipo de comprobante (por ejemplo, un recibo por honorarios E001 registrado como factura),
   el día y el mes invertidos, el importe en otra moneda o el total con IGV. */
const PISTA_MAX=60;
function tiposPosibles(serie){
  const s=rcSerie(serie);
  if(/^EB/.test(s))return ["03","07","08"];
  if(/^F/.test(s))return ["01","07","08"];
  if(/^B/.test(s))return ["03","07","08"];
  if(/^E\d{3}$/.test(s))return ["01","02","07","08"];
  return ["01","03","07","08","02"];
}
function variantesPista(a){
  const out=[],tipo=rcTipo(a.tipo)==="R1"?"02":rcTipo(a.tipo);
  for(const t of tiposPosibles(a.serie))if(t!==tipo)out.push({a:{...a,tipo:t},msg:`Existe en SUNAT como ${TIPO_CP[t]} (tipo ${t}) y no como ${TIPO_CP[tipo]||"tipo "+tipo}: corrige el tipo de comprobante en el registro`});
  const m=String(a.fecha||"").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(m&&m[1]!==m[2]&&+m[1]<=12){const fx=`${m[2]}/${m[1]}/${m[3]}`;out.push({a:{...a,fecha:fx},msg:`Existe con fecha ${fx}: el día y el mes están invertidos en el registro (${a.fecha})`})}
  const tot=Math.abs(+a.total||0);
  if(+a.tc>1.2)out.push({a:{...a,tc:0},msg:`Existe con importe S/ ${money(tot)}: el comprobante está en soles; quita la moneda extranjera y el tipo de cambio del registro`});
  else{const t=typeof tcSunat==="function"?tcSunat(rcFechaISO(a.fecha)):null;if(t&&+t.venta>1.2)out.push({a:{...a,tc:+t.venta},msg:`Existe con importe US$ ${money(tot/t.venta)}: el comprobante está en dólares; regístralo en moneda extranjera con el tipo de cambio ${t.venta}`})}
  if(!(+a.igv>0)&&["01","03","07","08"].includes(tipo)&&tot>0)out.push({a:{...a,total:r2(tot*1.18)},msg:`Existe con importe total ${money(tot*1.18)} (con IGV): en el registro figura el valor sin IGV`});
  return out.filter(v=>!paraSunat(v.a).motivo);
}
async function buscarPistas(items,progreso){
  const lista=items.slice(0,PISTA_MAX),reqs=[];
  for(const it of lista)variantesPista(it.a).forEach((v,i)=>{const id=`${it.clave}#${i}`;reqs.push({id,clave:it.clave,msg:v.msg,req:{...paraSunat(v.a).req,id}})});
  const hallado={};let hechos=0;
  for(let i=0;i<reqs.length;i+=LOTE_SUNAT){
    const lote=reqs.slice(i,i+LOTE_SUNAT);
    const r=await llamarSunat({comprobantes:lote.map(x=>x.req)});
    for(const x of r.resultados||[]){if(!x.ok||!["1","3"].includes(String(x.estadoCp)))continue;const z=lote.find(y=>y.id===x.id);if(z&&!hallado[z.clave])hallado[z.clave]=z.msg}
    hechos+=lote.length;if(progreso)progreso(hechos,reqs.length);
  }
  return {hallado,buscados:lista.map(it=>it.clave)};
}
/* después de consultar: busca la causa de los «no existe» nuevos y la guarda */
async function pistasDe(lista,{emp,per,guardar,progreso}){
  const nx=lista.filter(a=>{const g=DB.validaciones.get(paraSunat(a).clave);return cpeNoExiste(g)&&!g.pistaBuscada});
  if(!nx.length)return 0;
  try{
    const {hallado,buscados}=await buscarPistas(nx.map(a=>({a,clave:paraSunat(a).clave})),progreso);
    const filas=[];
    for(const c of buscados){const g=DB.validaciones.get(c),a=nx.find(z=>paraSunat(z).clave===c);if(!g||!a)continue;g.pista=hallado[c]||"";g.pistaBuscada=true;filas.push(filaGuardar(a,g,emp,per))}
    if(guardar)await guardarResultados(filas);
    return Object.keys(hallado).length;
  }catch(err){return 0}
}
/* datos que se enviaron a SUNAT (para compararlos con el PDF o XML) */
function enviadoSunatHtml(a){
  const p=paraSunat(a);if(p.motivo)return `<p class="note">No se consulta en SUNAT: ${escH(p.motivo)}.</p>`;
  const x=p.req;
  return `<div class="fmt-box enviado"><div class="eyebrow">Datos que se consultaron en SUNAT</div><table class="kv-tbl"><tbody>
    <tr><th>RUC del emisor</th><td class="mono">${escH(x.numRuc)}</td></tr><tr><th>Tipo</th><td class="mono">${escH(x.codComp)} · ${escH(TIPO_CP[x.codComp]||"")}</td></tr>
    <tr><th>Serie y número</th><td class="mono">${escH(x.numeroSerie)}-${escH(x.numero)}</td></tr><tr><th>Fecha de emisión</th><td class="mono">${escH(x.fechaEmision)}</td></tr>
    <tr><th>Importe total</th><td class="mono">${x.monto?escH(x.monto)+(p.convertido?` <span class="note">(importe ÷ T.C. ${escH(a.tc)} del registro)</span>`:""):'<span class="note">no se envía (comprobante físico)</span>'}</td></tr>
  </tbody></table><p class="note" style="margin:4px 0 0">Compáralos con el PDF o XML: si uno solo de estos datos es distinto, SUNAT responde «no existe».</p></div>`;
}
function pistaHtml(g){
  if(!g)return "";
  if(g.pista)return `<div class="alerta alerta-bad pista"><div class="alerta-head"><b>Se encontró la causa</b></div><p>${escH(g.pista)}.</p><p class="note">Se volvió a consultar cambiando un dato a la vez y SUNAT sí lo encontró así.</p></div>`;
  if(cpeNoExiste(g)&&g.pistaBuscada)return `<p class="note"><b>Se probó</b> con otros tipos de comprobante, el día y el mes invertidos, otra moneda y el total con IGV, y SUNAT tampoco lo encuentra: revisa la serie, el número y el RUC del emisor contra el PDF o XML, o pide al emisor que lo informe a SUNAT.</p>`;
  return "";
}

/* ---------- 3. Formato del registro de ventas: serie, número y documento del cliente ---------- */
const DOC_ANONIMO=d=>!d||/^[-0]+$/.test(d)||/^9{8,11}$/.test(d)||/^(SIN|VARIOS|CLIENTES?)/.test(d);
function formatoVentas(){
  const L=VAL.libros.ventas,key=`${L.length}|${VAL.ruc}`;
  if(VAL._fmtL===L&&VAL._fmtK===key&&VAL._fmt)return VAL._fmt;
  const m=new Map(),porClave={},porSerie={},porTipo={};
  for(const f of L){
    const k=`${rcTipo(f.tipo)}|${rcSerie(f.serie)}|${rcNum(f.numero)}`;(porClave[k]=porClave[k]||[]).push(f);
    const s=`${rcTipo(f.tipo)}|${rcSerie(f.serie)}`;porSerie[s]=(porSerie[s]||0)+1;porTipo[rcTipo(f.tipo)]=(porTipo[rcTipo(f.tipo)]||0)+1;
  }
  const seriesDe=t=>Object.entries(porSerie).filter(([s,n])=>s.startsWith(t+"|")&&n>=3).sort((a,b)=>b[1]-a[1]).map(([s])=>s.split("|")[1]);
  for(const f of L){
    const tipo=rcTipo(f.tipo),docC=String(f.docOrig||f.doc||"").replace(/\s+/g,"").toUpperCase(),dt=docTipoNorm(f.docTipo),anon=DOC_ANONIMO(docC);
    const out=revisarFormato({tipo,serie:f.serie,numero:f.numeroOrig||f.numero,docTipo:f.docTipo,doc:anon?"":docC},{ventas:true});
    const add=(k,g,nivel,msg)=>out.push({k,g,nivel,msg});
    const deFactura=tipo==="01"||(/^(07|08)$/.test(tipo)&&/^F/.test(rcSerie(f.serie)));
    const td=dt||(/^\d{11}$/.test(docC)?"6":/^\d{8}$/.test(docC)?"1":"");
    if(deFactura){
      if(anon)add("fmt_fac_ruc","doc","bad",`${tipo==="01"?"Factura":"Nota de una factura"} sin RUC del cliente: la factura se emite a un cliente con RUC`);
      else if(td&&td!=="6"&&td!=="0")add("fmt_fac_ruc","doc","bad",`${tipo==="01"?"Factura":"Nota de una factura"} emitida con ${DOC_IDENT[td]?DOC_IDENT[td][0]:"otro documento"} (${docC}): la factura se emite a un cliente con RUC, salvo exportación a no domiciliados (tipo 0)`);
    }
    if(docC&&VAL.ruc&&docC===VAL.ruc)add("fmt_mismo_ruc","doc","warn",`El cliente tiene el mismo RUC de la empresa (${docC}): revisa; solo es correcto en retiros de bienes o transferencias gratuitas`);
    if(tipo==="03"&&anon&&Math.abs(+f.total||0)>700)add("fmt_boleta700","doc","warn",`Boleta de S/ ${money(Math.abs(f.total))} sin documento del cliente: cuando supera S/ 700 se debe identificar al cliente (DNI u otro documento)`);
    const k=`${tipo}|${rcSerie(f.serie)}|${rcNum(f.numero)}`;
    if(porClave[k].length>1)add("fmt_dup","num","bad",`Comprobante repetido en el registro: ${rcSerie(f.serie)}-${f.numeroOrig||f.numero} está en las filas ${porClave[k].map(x=>x.fila).join(", ")}`);
    const n=porSerie[`${tipo}|${rcSerie(f.serie)}`],tot=porTipo[tipo]||0,hab=seriesDe(tipo);
    if(tot>=10&&n<=2&&n/tot<0.1&&hab.length&&!hab.includes(rcSerie(f.serie))&&!out.some(x=>x.k==="fmt_serie"))add("fmt_serie_rara","serie","warn",`La serie ${rcSerie(f.serie)} aparece solo en ${n} fila(s); la empresa emite ${(TIPO_PL[tipo]||["",tipoTxt(tipo)])[1]} con ${hab.slice(0,3).join(", ")}: revisa que no sea un error de digitación`);
    m.set(f,out);
  }
  VAL._fmtL=L;VAL._fmtK=key;VAL._fmt=m;return m;
}
const fmtV=f=>formatoVentas().get(f)||[];
/* textos de las alertas de formato según el libro (proveedor / cliente) */
function fmtInfo(k,libro){
  const F=FMT_INFO[k];if(!F)return {nivel:"warn",titulo:k,porque:"",accion:""};
  if(libro!=="ventas"||k==="fmt_mismo_ruc")return F;
  const r=s=>String(s).replace(/del proveedor/g,"del cliente").replace(/el proveedor/g,"el cliente").replace(/proveedor/g,"cliente");
  return {...F,titulo:r(F.titulo),porque:r(F.porque),accion:r(F.accion)};
}

/* ---------- 4. Conteo por archivo: comprobantes, aceptados, rechazados, observados ---------- */
const TIPO_PL={"01":["factura","facturas"],"03":["boleta","boletas"],"07":["nota de crédito","notas de crédito"],"08":["nota de débito","notas de débito"],"02":["recibo por honorarios","recibos por honorarios"],
  "04":["liquidación de compra","liquidaciones de compra"],"12":["ticket","tickets"],"14":["recibo de servicio público","recibos de servicios públicos"],"50":["DUA","DUA"],"91":["comprobante de no domiciliado","comprobantes de no domiciliados"]};
const CONTEO_IT=[["aceptado","ok","Aceptados por SUNAT","comprobante aceptado, emisor activo y habido"],["rechazado","bad","Rechazados","no existe, anulado o no autorizado"],
  ["observado","warn","Observados","aceptados, pero el emisor está de baja o no habido"],["formato","bad","Con errores de formato","serie, número o documento mal digitados"],["pendiente","info","Pendientes o sin validar","sin consultar, con error o que SUNAT no valida"]];
const plural=(n,s,p)=>`${n} ${n===1?s:p}`;
function conteoTipos(pt){return Object.entries(pt||{}).sort((a,b)=>b[1]-a[1]).map(([t,n])=>{const w=TIPO_PL[t];return w?plural(n,w[0],w[1]):`${n} de tipo ${t}`}).join(" · ")}
function conteoNuevo(){return {total:0,porTipo:{},aceptado:0,rechazado:0,observado:0,pendiente:0,formato:0}}
function conteoSumar(c,tipo,est,fmt){c.total++;const t=rcTipo(tipo)||"—";c.porTipo[t]=(c.porTipo[t]||0)+1;c[est]++;if(fmt)c.formato++}
/* compras: según el estado que dio SUNAT (por el TXT o por la consulta en línea) */
function estCompras(r){
  if(!r.estado&&!r.condicion&&!r.domicilio)return "pendiente";
  if(["pendiente","error","no_validable","incompleto"].includes(r.resultado)&&r.fuente!=="txt")return "pendiente";
  if(r.estado&&!RC_OK.estado.includes(r.estado))return "rechazado";
  if((r.condicion&&!RC_OK.condicion.includes(r.condicion))||(r.domicilio&&!RC_OK.domicilio.includes(r.domicilio)))return "observado";
  return r.estado?"aceptado":"pendiente";
}
function conteoCompras(res,modo){
  const c=conteoNuevo(),base=modo==="txt"?"txt":"excel";
  for(const r of res)if(r.origen===base)conteoSumar(c,r.tipo,estCompras(r),(r.formato||[]).length>0);
  c.soloTxt=modo==="ambos"?res.filter(r=>r.origen==="txt").length:0;
  return c;
}
/* ventas: según la consulta en línea */
function estVentas(r){
  if(r.resultado==="pendiente"||r.resultado==="error"||r.resultado==="no_validable")return "pendiente";
  const cp=String(r.estadoCp??"");
  if(cp&&!["1","3"].includes(cp))return "rechazado";
  if((r.estadoRuc&&r.estadoRuc!=="00")||(r.condDomiRuc&&r.condDomiRuc!=="00"))return "observado";
  return cp?"aceptado":"pendiente";
}
function conteoVentas(){const c=conteoNuevo();for(const f of VAL.libros.ventas)conteoSumar(c,f.tipo,estVentas(resultadoDe(f)),fmtV(f).length>0);return c}
function htmlConteo(c,attr,sel,extra){
  return `<div class="conteo-total"><div class="eyebrow">Comprobantes en el archivo</div><div class="v">${c.total}</div><div class="s">${escH(conteoTipos(c.porTipo))||"—"}${extra?`<br>${extra}`:""}</div></div>
    <div class="conteo-items">${CONTEO_IT.map(([k,cl,t,s])=>`<button type="button" class="conteo-it${c[k]?" "+cl:""}${sel==="est_"+k?" activo":""}" ${attr}="est_${k}"${c[k]?"":" disabled"} aria-pressed="${sel==="est_"+k}"><span class="n">${c[k]}</span><span class="t">${t}</span><span class="s">${s}</span></button>`).join("")}</div>`;
}
const filasConteo=(c,tituloTotal)=>[[tituloTotal||"Comprobantes en el archivo",c.total],...Object.entries(c.porTipo).sort((a,b)=>b[1]-a[1]).map(([t,n])=>[`· ${TIPO_CP[t]||"Tipo "+t} (${t})`,n]),...CONTEO_IT.map(([k,,t])=>[t,c[k]])];

/* ---------- 5. Reconsultar en SUNAT ---------- */
async function rcReconsultarTodo(){
  if(RC.corriendo||!RC.res||RC.res.desdeHistorial)return;
  const n=rcPorConsultar({todos:true}).length;
  if(!n){aviso("No hay comprobantes que se puedan consultar en SUNAT en este registro.");return}
  if(n>20&&!await confirmar("Volver a consultar en SUNAT",`Se consultarán otra vez ${n} comprobantes en SUNAT. Puede tardar unos minutos.`,"Consultar"))return;
  await rcConsultarSunat({todos:true});
  rcRecalcular();RC.validado=true;renderCompras();
  const c=RC.res.resumen.conteo;if(c)aviso(`Consulta lista: ${c.aceptado} aceptado(s), ${c.rechazado} rechazado(s), ${c.observado} observado(s).`);
  await rcGuardarHistorial();
}
async function rcReconsultarFila(i){
  const r=RC.res&&RC.res.filas[i];if(!r||RC.corriendo||RC.res.desdeHistorial)return;
  const f=RC.excel&&RC.excel.filas.find(x=>x.fila===r.fila);if(!f)return;
  const a=rcParaApi(f,rcEmpresaRuc());if(paraSunat(a).motivo){aviso(paraSunat(a).motivo);return}
  const b=q("[data-rc-reconsultar]");if(b){b.disabled=true;b.textContent="Consultando…"}
  await rcConsultarSunat({lista:[a]});
  rcRecalcular();renderCompras();
  const j=RC.res.filas.findIndex(x=>x.origen==="excel"&&x.fila===r.fila);if(j>=0)rcDetalle(j);
}
async function cpeReconsultarFila(i){
  const it=(VAL.vista||[])[i];if(!it||VAL.corriendo)return;
  const b=q("[data-cpe-reconsultar]");if(b){b.disabled=true;b.textContent="Consultando…"}
  await validarComprobantes(true,[it.f]);
  const j=(VAL.vista||[]).findIndex(x=>x.f===it.f);if(j>=0)abrirCpe(j);
}

/* ---------- 6. Mantenimiento: pausa de Supabase, espacio usado, limpieza de un año y copia ---------- */
const MANT={sql8:false,uso:null,antiguos:null,cargando:false};
const esPausa=err=>{const m=String((err&&(err.message||err.error_description||err.msg))||err||""),st=err&&err.status;return /Failed to fetch|NetworkError|network|fetch failed|paused|Load failed|<html/i.test(m)||st===0||st===540||st===502||st===503||st===504||st===522||st===523};
const PAUSA_TXT="No hay conexión con la base de datos. Si tu internet funciona, lo más probable es que Supabase haya pausado el proyecto por no usarse en 7 días.";
function mostrarPausa(){
  const b=q("#loginPausa");if(b)b.hidden=false;
}
/* periodo desde el que se conserva: en diciembre de 2026 se conservan los periodos desde 202512 */
function periodoCorte(d=new Date()){return `${d.getFullYear()-1}${p2(d.getMonth()+1)}`}
async function traerAntiguos(tabla,cols,corte){
  const out=[];const paso=1000;
  for(let desde=0;;desde+=paso){const {data,error}=await sb.from(tabla).select(cols).lt("periodo",corte).order("id").range(desde,desde+paso-1);if(error)throw error;out.push(...data);if(data.length<paso)break}
  return out;
}
async function cargarMantenimiento(){
  MANT.sql8=false;
  try{const {error}=await sb.rpc("latido");if(error)throw error;MANT.sql8=true}catch(err){MANT.sql8=false}
  if(!DB.admin){renderMantenimiento();return}
  if(MANT.sql8){try{const {data,error}=await sb.rpc("uso_espacio");if(error)throw error;MANT.uso=data}catch(err){MANT.uso=null}}
  try{
    const corte=periodoCorte();
    const [a,b]=await Promise.all([DB.v5?traerAntiguos("validaciones_compras","id,periodo",corte):[],DB.v3?traerAntiguos("validaciones_cpe","id,periodo",corte):[]]);
    MANT.antiguos={corte,compras:a.length,cpe:b.length};
  }catch(err){MANT.antiguos=null}
  renderMantenimiento();
}
const mb=b=>(b/1048576).toLocaleString("es-PE",{maximumFractionDigits:1});
function diasDesdeCopia(){const t=prefs().ultimaCopia;return t?Math.floor((Date.now()-new Date(t).getTime())/864e5):null}
function renderMantenimiento(){
  const box=q("#mantCard");if(!box)return;
  const ad=DB.admin;
  q("#mantSql").hidden=MANT.sql8;
  /* espacio */
  const u=MANT.uso,ue=q("#mantUso");
  if(u&&u.total){const lim=+u.limite||524288000,pct=Math.min(100,Math.round(u.total/lim*1000)/10),cl=pct>=85?"bad":pct>=70?"warn":"ok";
    const top=Object.entries(u.tablas||{}).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([t,b])=>`${escH(NOMBRE_TABLA[t]||t)}: ${mb(b)} MB`).join(" · ");
    ue.innerHTML=`<div class="uso-barra" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Espacio usado de la base de datos"><span class="${cl}" style="width:${Math.max(2,pct)}%"></span></div>
      <p class="note" style="margin:4px 0 0"><b>${mb(u.total)} MB de ${mb(lim)} MB (${pct}%)</b>${pct>=70?` · <span class="chip ${cl}">Conviene limpiar</span>`:""}</p><p class="note" style="margin:2px 0 0">Lo que más ocupa: ${top||"—"}</p>`}
  else ue.innerHTML=`<p class="note" style="margin:0">${!ad?"Solo la administradora ve el espacio usado.":MANT.sql8?"No se pudo leer el espacio usado.":"Para ver el espacio usado ejecuta supabase_actualizacion_v8.sql."}</p>`;
  /* limpieza */
  const A=MANT.antiguos,le=q("#mantLimpieza"),n=A?A.compras+A.cpe:0;
  le.innerHTML=!ad?`<p class="note" style="margin:0">Solo la administradora puede limpiar el historial.</p>`
    :!A?`<p class="note" style="margin:0">No se pudo revisar el historial antiguo.</p>`
    :n?`<p style="margin:0">Hay <b>${A.compras}</b> validación(es) de compras y <b>${A.cpe}</b> consulta(s) a SUNAT de periodos anteriores a <b>${perLabel(A.corte).toLowerCase()}</b> (más de un año).</p>
      <p class="note" style="margin:2px 0 6px">Primero se descarga el reporte en Excel con todo y después se borra de la base de datos.</p>
      <button class="btn sm" type="button" id="mantLimpiar"${MANT.sql8?"":" disabled title=\"Falta ejecutar supabase_actualizacion_v8.sql\""}>Descargar reporte y limpiar</button>`
    :`<p class="note" style="margin:0">No hay información de más de un año. Se conservan los periodos desde ${perLabel(A.corte).toLowerCase()}.</p>`;
  /* copia */
  const d=diasDesdeCopia();q("#mantCopia").innerHTML=d==null?"Todavía no descargaste una copia de seguridad desde este navegador.":d===0?"Última copia descargada hoy.":`Última copia descargada hace ${d} día(s).`;
  /* aviso en el panel */
  const dm=q("#dashMant");if(dm){const avisos=[];
    if(ad&&n)avisos.push(`<article class="alerta alerta-warn"><div class="alerta-head"><span class="chip warn">${n}</span><b>Información de más de un año</b><button type="button" class="linkbtn" data-go="config">Ir a Mantenimiento</button></div><p>Descarga el reporte y limpia el historial para no llenar la base de datos.</p></article>`);
    if(ad&&u&&u.total&&u.total/(+u.limite||524288000)>=0.7)avisos.push(`<article class="alerta alerta-bad"><div class="alerta-head"><b>La base de datos va por el ${Math.round(u.total/(+u.limite||524288000)*100)}% de su espacio</b><button type="button" class="linkbtn" data-go="config">Ver espacio</button></div><p>Cuando se llena, Supabase deja de guardar datos nuevos. Limpia el historial antiguo.</p></article>`);
    if(ad&&(d==null||d>=30))avisos.push(`<article class="alerta alerta-info"><div class="alerta-head"><b>Descarga la copia de seguridad del mes</b><button type="button" class="linkbtn" data-go="config">Descargar copia</button></div><p>${d==null?"Aún no hay una copia descargada desde este navegador.":`La última fue hace ${d} días.`} Guárdala en tu computadora o en Drive: el plan gratuito de Supabase no guarda copias automáticas.</p></article>`);
    dm.hidden=!avisos.length;dm.innerHTML=avisos.length?`<div class="alertas-lista">${avisos.join("")}</div>`:""}
}
const NOMBRE_TABLA={validaciones_compras:"Historial de compras",validaciones_cpe:"Consultas a SUNAT",exportaciones:"Exportaciones PLAME",empresas:"Empresas",ajustes_periodo:"Correcciones",configuracion_empresa:"Configuración",
  notas_periodo:"Comentarios",sugerencias:"Sugerencias",codigos_plame:"Códigos PLAME",cuentas_concar:"Cuentas CONCAR",tipo_cambio:"Tipo de cambio",flujo_mensual:"Flujo del mes",
  sunat_codigos:"Tablas SUNAT",sunat_parametros:"Parámetros SUNAT",sunat_cronograma:"Cronograma SUNAT",administradores:"Administradoras",correo_config:"Avisos por correo"};
/* reporte en Excel: validaciones de compras (un renglón por comprobante) y consultas a SUNAT */
async function reporteHistorial({desde,hasta,ruc,antiguos}){
  const filtrar=qy=>{if(antiguos)qy=qy.lt("periodo",antiguos);else{if(desde)qy=qy.gte("periodo",desde);if(hasta)qy=qy.lte("periodo",hasta)}if(ruc)qy=qy.eq("ruc_empresa",ruc);return qy};
  const traer=async(tabla,cols)=>{const out=[];for(let d=0;;d+=500){const {data,error}=await filtrar(sb.from(tabla).select(cols)).order("id").range(d,d+499);if(error)throw error;out.push(...data);if(data.length<500)break}return out};
  const [vc,cpe]=await Promise.all([DB.v5?traer("validaciones_compras","*"):[],DB.v3?traer("validaciones_cpe","*"):[]]);
  const nomE=r=>{const e=DB.empresas.find(x=>x.ruc===r);return e?e.nombre:r};
  const filasVc=[];for(const h of vc)for(const r of h.resultados||[])filasVc.push([h.ruc_empresa,nomE(h.ruc_empresa),h.periodo,fechaHora(h.creado_en),h.usuario_email||"",r.ruc||"",r.proveedor||"",r.tipo||"",r.serie||"",r.numero||"",r.fechaX||r.fechaT||"",r.totalX??r.totalT??"",r.estado||"",r.condicion||"",r.domicilio||"",(RC_RES[r.resultado]||["",r.resultado||""])[1],(r.formato||[]).map(x=>x.msg).join(" · ")]);
  const filasCpe=cpe.map(x=>{const o=obsLeer(x.observaciones);return [x.ruc_empresa,nomE(x.ruc_empresa),x.periodo,x.libro,x.ruc_emisor,x.razon_social||"",x.cod_comp,x.serie,x.numero,x.fecha_emision,x.monto??"",CP_TXT[x.estado_cp]||x.estado_cp||"",RUC_TXT[x.estado_ruc]||x.estado_ruc||"",DOM_TXT[x.cond_domicilio]||x.cond_domicilio||"",x.resultado,[x.detalle,o.pista].filter(Boolean).join(" · "),fechaHora(x.validado_en)]});
  const t=antiguos?`HISTORIAL ANTERIOR A ${perLabel(antiguos).toUpperCase()}`:`HISTORIAL ${desde?perLabel(desde).toUpperCase():"DESDE EL INICIO"} - ${hasta?perLabel(hasta).toUpperCase():"HASTA HOY"}`;
  const e=ruc?DB.empresas.find(x=>x.ruc===ruc):null;
  const hojas=[
    {nombre:"Resumen",titulo:`INORDER - ${t}`,cols:[{h:"Concepto",w:46,al:"left",negrita:true},{h:"Valor",w:40,al:"left"}],filas:[["Empresa",e?e.nombre:"Todas"],["Validaciones de compras guardadas",String(vc.length)],["Comprobantes en esas validaciones",String(filasVc.length)],["Consultas a SUNAT (ventas y compras)",String(cpe.length)],["Generado",fechaHora(new Date().toISOString())+" por "+(DB.user?DB.user.email:"")]]},
    {nombre:"Validaciones de compras",titulo:`VALIDACIONES DE COMPRAS - ${t}`,cols:[{h:"RUC empresa",w:13,tipo:"entero"},{h:"Empresa",w:28,al:"left",wrap:true},{h:"Periodo",w:9},{h:"Validado",w:16},{h:"Usuario",w:22,al:"left"},{h:"RUC proveedor",w:13,tipo:"entero"},{h:"Proveedor",w:28,al:"left",wrap:true},{h:"Tipo",w:6},{h:"Serie",w:8},{h:"Número",w:11},{h:"Emisión",w:11,tipo:"fecha"},{h:"Importe",w:12,tipo:"importe"},{h:"Estado",w:13},{h:"Contribuyente",w:13},{h:"Domicilio",w:12},{h:"Resultado",w:18},{h:"Registro mal digitado",w:36,al:"left",wrap:true}],filas:filasVc},
    {nombre:"Consultas SUNAT",titulo:`CONSULTAS A SUNAT - ${t}`,cols:[{h:"RUC empresa",w:13,tipo:"entero"},{h:"Empresa",w:28,al:"left",wrap:true},{h:"Periodo",w:9},{h:"Libro",w:9},{h:"RUC emisor",w:13,tipo:"entero"},{h:"Razón social",w:28,al:"left",wrap:true},{h:"Tipo",w:6},{h:"Serie",w:8},{h:"Número",w:11},{h:"Emisión",w:11,tipo:"fecha"},{h:"Importe",w:12,tipo:"importe"},{h:"Estado",w:13},{h:"Contribuyente",w:13},{h:"Domicilio",w:12},{h:"Resultado",w:12},{h:"Detalle",w:34,al:"left",wrap:true},{h:"Consultado",w:16}],filas:filasCpe}
  ];
  await exportarFormato(`REPORTE_HISTORIAL_${antiguos?"ANTERIOR_"+antiguos:(desde||"INICIO")+"_"+(hasta||"HOY")}${e?"_"+nombreArchivo(e.nombre):""}.xlsx`,hojas,{color:e?colorDe(e):null});
  return {vc:vc.length,cpe:cpe.length,comprobantes:filasVc.length};
}
async function limpiarAntiguos(){
  const A=MANT.antiguos;if(!A||!DB.admin||!MANT.sql8)return;
  const b=q("#mantLimpiar");if(b){b.disabled=true;b.textContent="Preparando el reporte…"}
  try{
    const r=await reporteHistorial({antiguos:A.corte});
    if(!await confirmar("Limpiar el historial",`Se descargó el reporte con ${r.vc} validación(es) de compras y ${r.cpe} consulta(s) a SUNAT anteriores a ${perLabel(A.corte).toLowerCase()}. Revisa que el Excel se haya guardado. ¿Borrar ahora esa información de la base de datos? No se puede deshacer.`,"Borrar")){renderMantenimiento();return}
    for(const t of [DB.v5&&"validaciones_compras",DB.v3&&"validaciones_cpe"].filter(Boolean)){const {error}=await sb.from(t).delete().lt("periodo",A.corte);if(error)throw error}
    RC.historial=RC.historial.filter(h=>String(h.periodo)>=A.corte);
    aviso(`Historial limpio: se borraron ${r.vc} validación(es) de compras y ${r.cpe} consulta(s) a SUNAT de más de un año.`);
    await cargarMantenimiento();renderRcHistorial();
  }catch(err){aviso("No se pudo limpiar el historial: "+mensajeError(err));renderMantenimiento()}
}
async function extraerReporte(){
  const d=q("#mantDesde").value,h=q("#mantHasta").value,ruc=q("#mantEmpresa").value;
  const per=v=>v?v.replace("-",""):"";
  if(d&&h&&per(d)>per(h)){aviso("El periodo «desde» es posterior a «hasta»");return}
  const b=q("#mantExtraer");b.disabled=true;b.textContent="Preparando…";
  try{const r=await reporteHistorial({desde:per(d),hasta:per(h),ruc});aviso(r.vc+r.cpe?`Reporte descargado: ${r.comprobantes} comprobante(s) de ${r.vc} validación(es) de compras y ${r.cpe} consulta(s) a SUNAT.`:"Reporte descargado (no hay información en ese rango).")}
  catch(err){aviso("No se pudo generar el reporte: "+mensajeError(err))}
  finally{b.disabled=false;b.textContent="Extraer reporte"}
}
function enlazarV91(){
  q("#rcReconsultar").addEventListener("click",rcReconsultarTodo);
  q("#dlgRc").addEventListener("click",e=>{const b=e.target.closest("[data-rc-reconsultar]");if(b)rcReconsultarFila(+b.dataset.rcReconsultar)});
  q("#dlgCpe").addEventListener("click",e=>{const b=e.target.closest("[data-cpe-reconsultar]");if(b)cpeReconsultarFila(+b.dataset.cpeReconsultar)});
  q("#sunatConteoBox").addEventListener("click",e=>{const d=e.target.closest("[data-diag]");if(!d)return;VAL.diag=VAL.diag===d.dataset.diag?"":d.dataset.diag;renderSunat();if(VAL.diag)q("#sunatTabla").closest("section,div.scroll").scrollIntoView({behavior:"smooth",block:"start"})});
  q("#mantCard").addEventListener("click",e=>{if(e.target.closest("#mantLimpiar"))limpiarAntiguos();if(e.target.closest("#mantExtraer"))extraerReporte();if(e.target.closest("#mantRevisar"))cargarMantenimiento()});
}
function renderMantEmpresas(){const s=q("#mantEmpresa");if(!s)return;const v=s.value;s.innerHTML=`<option value="">Todas las empresas</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)}</option>`).join("");s.value=v}
/* ---------- 7. Textos nuevos de las alertas ---------- */
DIAG_INFO.obs_pista={nivel:"bad",titulo:"SUNAT lo encuentra con otro dato",porque:"Con los datos del registro SUNAT responde «no existe», pero al volver a consultar cambiando un dato a la vez sí lo encontró. El dato indicado está mal registrado.",accion:"Corrige en el registro el dato indicado (tipo, fecha, moneda o importe) y vuelve a validar."};
DIAG_INFO.cambio={nivel:"info",titulo:"Datos corregidos: falta volver a consultar",porque:"La fecha o el importe del registro cambiaron desde la última consulta a SUNAT, así que esa respuesta ya no sirve.",accion:"Pulsa «Validar comprobantes» (en ventas, «Validar con SUNAT»): se consultan de nuevo."};
Object.assign(FMT_INFO,{
  fmt_tipo:{nivel:"warn",g:"serie",titulo:"Serie que parece de otro tipo de comprobante",porque:"Algunas series se usan casi siempre para un tipo de comprobante: FC01 o BC01 para notas de crédito, FD01 o BD01 para notas de débito, EB01 para boletas emitidas en SOL. Si el tipo registrado no coincide, puede ser un error.",accion:"Revisa el tipo con el PDF o XML. Si al validar SUNAT dice «no existe», la página prueba los otros tipos y te dice cuál es."},
  fmt_mismo_ruc:{nivel:"warn",g:"doc",titulo:"Mismo RUC de la empresa",porque:"El documento del cliente o del proveedor es el RUC de la propia empresa. En ventas solo es correcto en retiros de bienes o transferencias gratuitas; en compras, solo en la liquidación de compra.",accion:"Revisa el documento en el registro; suele ser un RUC copiado de otra fila o columna."},
  fmt_fac_ruc:{nivel:"bad",g:"doc",titulo:"Factura sin RUC del cliente",porque:"La factura (y sus notas de crédito y débito) se emite a clientes con RUC para que puedan usar el crédito fiscal. Con DNI u otro documento corresponde una boleta, salvo exportaciones a no domiciliados (documento tipo 0).",accion:"Corrige el tipo y número de documento del cliente, o revisa si el comprobante debió ser una boleta."},
  fmt_boleta700:{nivel:"warn",g:"doc",titulo:"Boleta mayor a S/ 700 sin documento del cliente",porque:"Cuando el importe total de una boleta supera S/ 700 se deben consignar los nombres y el documento de identidad del cliente.",accion:"Completa el DNI u otro documento del cliente en el registro y en el comprobante."},
  fmt_dup:{nivel:"bad",g:"num",titulo:"Comprobante repetido en el registro",porque:"El mismo tipo, serie y número aparece más de una vez. Puede ser un registro doble que duplica las ventas y el IGV.",accion:"Revisa las filas indicadas y elimina el registro doble en CONCAR."},
  fmt_serie_rara:{nivel:"warn",g:"serie",titulo:"Serie distinta a las que usa la empresa",porque:"La empresa emite casi todos sus comprobantes de ese tipo con pocas series. Una serie que aparece una o dos veces suele ser un error de digitación (F010 en vez de F001).",accion:"Compara la serie con el comprobante emitido y corrígela si corresponde."}
});
function cumpleDiagV(f,r,k){
  if(k==="tc_dif")return revisarTC(f).length>0;
  if(k==="est_formato")return fmtV(f).length>0;
  if(k.startsWith("est_"))return estVentas(r)===k.slice(4);
  if(k.startsWith("fmt_"))return fmtV(f).some(x=>x.k===k);
  return diagnosticos(r).includes(k);
}
function alertasFmtVentas(){
  if(VAL.tab!=="ventas")return "";
  const por={};for(const f of VAL.libros.ventas)for(const x of fmtV(f))(por[x.k]=por[x.k]||[]).push([f,x]);
  return Object.keys(por).sort((a,b)=>DIAG_ORDEN[fmtInfo(a,"ventas").nivel]-DIAG_ORDEN[fmtInfo(b,"ventas").nivel]||por[b].length-por[a].length).map(k=>{const F=fmtInfo(k,"ventas"),L=por[k];
    return `<article class="alerta alerta-${F.nivel}${VAL.diag===k?" activa":""}"><div class="alerta-head"><span class="chip ${F.nivel}">${L.length}</span><b>${escH(F.titulo)}</b><button type="button" class="linkbtn" data-diag="${k}" aria-pressed="${VAL.diag===k}">${VAL.diag===k?"Mostrando":"Ver comprobantes"}</button></div>
      <p>${escH(F.porque)}<span class="fmt-ej">${L.slice(0,3).map(([f,x])=>escH(`fila ${f.fila}: ${x.msg}`)).join("<br>")}${L.length>3?"<br>…":""}</span></p><p class="note"><b>Qué hacer:</b> ${escH(F.accion)}</p></article>`}).join("");
}
const BTN_RECONSULTA=(attr,i)=>`<div class="row" style="gap:8px;align-items:center"><button type="button" class="btn ghost sm" ${attr}="${i}">Volver a consultar en SUNAT</button><span class="note">Útil si el emisor lo informó a SUNAT después de la primera consulta. Si corregiste el registro, vuelve a subirlo: lo corregido se consulta solo.</span></div>`;
function cpeDetalleExtra(f,r,i){
  const fm=VAL.tab==="ventas"?fmtV(f):[];
  return `${fm.length?`<div class="fmt-box"><div class="eyebrow">Registro mal digitado</div><ul>${fm.map(z=>`<li class="fmt-${z.nivel}">${escH(z.msg)}<div class="note">${escH(fmtInfo(z.k,"ventas").accion)}</div></li>`).join("")}</ul></div>`:""}${pistaHtml(r)}${enviadoSunatHtml(f)}${paraSunat(f).motivo?"":BTN_RECONSULTA("data-cpe-reconsultar",i)}`;
}
function rcDetalleExtra(r,f,i){
  if(!f||r.origen!=="excel")return "";
  const a=rcParaApi(f,rcEmpresaRuc());
  return `${pistaHtml(r.api)}${r.fuente!=="txt"?enviadoSunatHtml(a):""}${paraSunat(a).motivo?"":BTN_RECONSULTA("data-rc-reconsultar",i)}`;
}
function ejemplosPista(L){return L.length?`<span class="fmt-ej">${L.slice(0,3).map(([d,m])=>escH(`${d}: ${m}`)).join("<br>")}${L.length>3?"<br>…":""}</span>`:""}


/* =====================================================================
   9d. Versión 9.2: plan de cuentas, reglas por descripción, centros de costo,
       planilla y beneficios sociales, comprobantes desde PDF, XML, imágenes,
       SIRE y facturadoras, y carga masiva de compras para CONCAR
   ===================================================================== */

/* ---------- 1. Plan de cuentas por empresa ---------- */
const PLAN={porRuc:{},cargando:{}};
const CCS={porRuc:{},trab:{},cargado:false};
const FMT_REG={porRuc:{}};
const CC_BASE=[["100","Producción"],["200","Administración"],["300","Ventas"],["400","Financiero"]];
async function cargarV92(){
  DB.v9sql=false;
  try{const {error}=await sb.from("plan_cuentas").select("id").limit(1);if(error)throw error;DB.v9sql=true}
  catch(err){if(esFaltaTabla(err)){DB.v9sql=false;return}throw err}
  const [cc,tr,fm]=await Promise.all([traerTodo("centros_costo","*","id"),traerTodo("trabajador_cc","*","id"),traerTodo("formatos_registro","*","id")]);
  CCS.porRuc={};for(const r of cc)(CCS.porRuc[r.ruc_empresa]=CCS.porRuc[r.ruc_empresa]||[]).push({codigo:r.codigo,nombre:r.nombre});
  CCS.trab={};for(const r of tr)(CCS.trab[r.ruc_empresa]=CCS.trab[r.ruc_empresa]||{})[r.doc]={cc:r.cc,nombre:r.nombre};
  FMT_REG.porRuc={};for(const r of fm)(FMT_REG.porRuc[r.ruc_empresa]=FMT_REG.porRuc[r.ruc_empresa]||{})[r.firma]={nombre:r.nombre,mapa:r.mapa||{}};
  CCS.cargado=true;
}
/* el plan de una empresa se lee la primera vez que se usa (puede tener miles de cuentas) */
async function asegurarPlan(ruc){
  if(!DB.v9sql||!/^\d{11}$/.test(ruc)||PLAN.porRuc[ruc]||PLAN.cargando[ruc])return false;
  PLAN.cargando[ruc]=true;
  try{
    const out=[];for(let d=0;;d+=1000){const {data,error}=await sb.from("plan_cuentas").select("cuenta,nombre,analitica,anexo,pide_cc,moneda").eq("ruc_empresa",ruc).order("cuenta").range(d,d+999);if(error)throw error;out.push(...data);if(data.length<1000)break}
    PLAN.porRuc[ruc]=planDeFilas(out);return true;
  }catch(err){aviso("No se pudo leer el plan de cuentas: "+mensajeError(err));return false}
  finally{delete PLAN.cargando[ruc]}
}
function planDeFilas(filas){const m=new Map();for(const r of filas)m.set(String(r.cuenta),{cuenta:String(r.cuenta),nombre:r.nombre||"",analitica:r.analitica!==false,anexo:r.anexo||"",pide_cc:!!r.pide_cc,moneda:r.moneda||""});return {m,anal:[...m.values()].filter(x=>x.analitica).map(x=>x.cuenta).sort()}}
const planDe=ruc=>{const P=PLAN.porRuc[ruc];return P&&P.m.size?P:null};
const cuentaPlan=(ruc,c)=>{const P=planDe(ruc);return P?P.m.get(String(c||""))||null:null};
/* cuenta sugerida «6211» → primera cuenta de movimiento de tu plan que empieza así (621101) */
function resolverCuenta(ruc,c){
  c=String(c||"").trim();const P=planDe(ruc);if(!P||!/^\d+$/.test(c))return c;
  const x=P.m.get(c);if(x&&x.analitica)return c;
  const y=P.anal.find(a=>a.startsWith(c));return y||c;
}
/* lee el plan exportado por CONCAR (CUENTA · DESCRIPCION · TIP. CTA. · ANE · CEN. COS. · MON.) o una lista simple */
function leerPlanCuentas(wb){
  for(const n of wb.SheetNames){
    const aoa=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:false,defval:""});
    for(let i=0;i<Math.min(aoa.length,40);i++){
      const L=(aoa[i]||[]).map(nrm);const ci=L.findIndex(t=>/^(CUENTA|CODIGO|CTA\.?|N° CUENTA|NUMERO DE CUENTA)$/.test(t)),di=L.findIndex(t=>/^(DESCRIPCION|NOMBRE|DENOMINACION)/.test(t));
      if(ci<0||di<0)continue;
      const ti=L.findIndex(t=>/^TIP\.? ?CTA|^TIPO( DE)? CUENTA/.test(t)),ai=L.findIndex(t=>/^ANE\.?$|^ANEXO$|^TIPO ANEXO/.test(t)),cci=L.findIndex(t=>/^CEN\.? ?COS|^CENTRO DE COSTO|^C\.? ?COSTO/.test(t)),mi=L.findIndex(t=>/^MON\.?$|^MONEDA$/.test(t));
      const out=[];
      for(let r=i+1;r<aoa.length;r++){
        const fila=aoa[r]||[];const cta=String(fila[ci]||"").trim();if(!/^\d{1,12}$/.test(cta))continue;
        const tip=ti>=0?String(fila[ti]||"").trim():"";const nom=String(fila[di]||"").replace(/\s+/g," ").trim();
        out.push({cuenta:cta,nombre:nom.slice(0,120),analitica:ti>=0?!!tip:cta.length>=6,anexo:ai>=0?String(fila[ai]||"").trim().slice(0,2):"",pide_cc:cci>=0?/^S/i.test(String(fila[cci]||"").trim()):false,moneda:mi>=0?String(fila[mi]||"").trim().slice(0,3):""});
      }
      if(out.length)return {hoja:n,cuentas:out,conTipo:ti>=0,conCC:cci>=0,conAnexo:ai>=0};
    }
  }
  throw new Error("No encontré las columnas «Cuenta» y «Descripción» del plan de cuentas.");
}
async function importarPlan(file,reemplazar){
  const ruc=CTX.ruc;if(!/^\d{11}$/.test(ruc)){aviso("Elige primero la empresa en la barra de arriba");return}
  if(!DB.v9sql){aviso("Para guardar el plan de cuentas ejecuta supabase_actualizacion_v9.sql en Supabase.");return}
  try{
    const wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array"});const P=leerPlanCuentas(wb);
    const filas=P.cuentas.map(x=>({ruc_empresa:ruc,...x}));
    for(let i=0;i<filas.length;i+=500){const {error}=await sb.from("plan_cuentas").upsert(filas.slice(i,i+500),{onConflict:"ruc_empresa,cuenta"});if(error)throw error}
    let quitadas=0;
    if(reemplazar){const nuevas=new Set(filas.map(f=>f.cuenta));const viejas=[...((PLAN.porRuc[ruc]||{m:new Map()}).m.keys())].filter(c=>!nuevas.has(c));
      for(let i=0;i<viejas.length;i+=200){const {error}=await sb.from("plan_cuentas").delete().eq("ruc_empresa",ruc).in("cuenta",viejas.slice(i,i+200));if(error)throw error}quitadas=viejas.length}
    delete PLAN.porRuc[ruc];await asegurarPlan(ruc);
    const an=filas.filter(f=>f.analitica).length,cc=filas.filter(f=>f.pide_cc).length;
    aviso(`Plan de cuentas importado: ${filas.length} cuentas (${an} de movimiento${P.conCC?`, ${cc} piden centro de costo`:""})${quitadas?`, ${quitadas} quitada(s)`:""}.`);
    renderConcar();
  }catch(err){aviso("No se pudo importar el plan: "+mensajeError(err))}
}
async function guardarCuentaPlan(ruc,x){
  if(!DB.v9sql){aviso("Ejecuta supabase_actualizacion_v9.sql en Supabase.");return false}
  const {error}=await sb.from("plan_cuentas").upsert([{ruc_empresa:ruc,...x}],{onConflict:"ruc_empresa,cuenta"});
  if(error){aviso(mensajeError(error));return false}
  const P=PLAN.porRuc[ruc]||(PLAN.porRuc[ruc]=planDeFilas([]));P.m.set(x.cuenta,{...x});P.anal=[...P.m.values()].filter(y=>y.analitica).map(y=>y.cuenta).sort();return true;
}
async function quitarCuentaPlan(ruc,cuenta){
  const {error}=await sb.from("plan_cuentas").delete().eq("ruc_empresa",ruc).eq("cuenta",cuenta);
  if(error){aviso(mensajeError(error));return false}
  const P=PLAN.porRuc[ruc];if(P){P.m.delete(cuenta);P.anal=P.anal.filter(a=>a!==cuenta)}return true;
}

/* ---------- 2. Centros de costo ---------- */
const ccDe=ruc=>(CCS.porRuc[ruc]&&CCS.porRuc[ruc].length?CCS.porRuc[ruc]:CC_BASE.map(([codigo,nombre])=>({codigo,nombre,base:true})));
const ccNombre=(ruc,c)=>{const x=ccDe(ruc).find(y=>y.codigo===c);return x?x.nombre:""};
const ccTrab=(ruc,doc)=>((CCS.trab[ruc]||{})[doc]||{}).cc||"";
async function guardarCentros(ruc,lista){
  if(!DB.v9sql){aviso("Ejecuta supabase_actualizacion_v9.sql en Supabase.");return false}
  const prev=(CCS.porRuc[ruc]||[]).map(x=>x.codigo),nuevos=lista.map(x=>x.codigo);
  if(lista.length){const {error}=await sb.from("centros_costo").upsert(lista.map(x=>({ruc_empresa:ruc,codigo:x.codigo,nombre:x.nombre})),{onConflict:"ruc_empresa,codigo"});if(error){aviso(mensajeError(error));return false}}
  const quitar=prev.filter(c=>!nuevos.includes(c));
  if(quitar.length){const {error}=await sb.from("centros_costo").delete().eq("ruc_empresa",ruc).in("codigo",quitar);if(error){aviso(mensajeError(error));return false}}
  CCS.porRuc[ruc]=lista.map(x=>({codigo:x.codigo,nombre:x.nombre}));return true;
}
async function guardarCCTrab(ruc,lista){
  if(!DB.v9sql){aviso("Ejecuta supabase_actualizacion_v9.sql en Supabase.");return false}
  const llenas=lista.filter(x=>x.cc),vacias=lista.filter(x=>!x.cc&&ccTrab(ruc,x.doc));
  if(llenas.length){const {error}=await sb.from("trabajador_cc").upsert(llenas.map(x=>({ruc_empresa:ruc,doc:x.doc,nombre:String(x.nombre||"").slice(0,120),cc:x.cc})),{onConflict:"ruc_empresa,doc"});if(error){aviso(mensajeError(error));return false}}
  if(vacias.length){const {error}=await sb.from("trabajador_cc").delete().eq("ruc_empresa",ruc).in("doc",vacias.map(x=>x.doc));if(error){aviso(mensajeError(error));return false}}
  const m=(CCS.trab[ruc]=CCS.trab[ruc]||{});for(const x of llenas)m[x.doc]={cc:x.cc,nombre:x.nombre};for(const x of vacias)delete m[x.doc];
  return true;
}

/* ---------- 3. Reglas por descripción, proveedor y cliente ----------
   Se guardan en cuentas_concar: «pal:ALQUILER,ARRENDAMIENTO» → cuenta (y el centro de costo en «valor»). */
const palabrasDe=clave=>clave.slice(4).split(",").map(s=>s.trim()).filter(Boolean);
function reglasPalabra(ruc,libro){return reglas(ruc,libro,"pal:").map(r=>({...r,palabras:palabrasDe(r.clave)})).sort((a,b)=>Math.max(...b.palabras.map(p=>p.length))-Math.max(...a.palabras.map(p=>p.length)))}
function buscarPalabra(ruc,libro,texto){
  const t=" "+nrm(texto||"").replace(/[^A-Z0-9Ñ]+/g," ")+" ";if(t.trim()==="")return null;
  for(const r of reglasPalabra(ruc,libro))for(const p of r.palabras){const q0=" "+nrm(p).replace(/[^A-Z0-9Ñ]+/g," ").trim()+" ";if(q0.trim()&&t.includes(q0))return {...r,palabra:p}}
  return null;
}
/* cuenta de gasto (compras) o de ingreso (ventas) de un comprobante y su centro de costo */
function cuentaDe(ruc,libro,d,usadas){
  const base=ctaConf(ruc,"general","centro_costo");
  const man=CON.manual[(libro==="compras"?"C|":"V|")+d.clave];if(man)return {cuenta:man.cuenta||man,cc:man.cc!=null?man.cc:base,origen:"elegida aquí"};
  const doc=String(d.doc||"").replace(/\D/g,"");
  const pr=(CTA.porRuc[ruc]||{})[ctaKey(libro,(libro==="compras"?"prov:":"cli:")+doc)];
  if(pr&&pr.cuenta)return {cuenta:pr.cuenta,cc:pr.valor||base,origen:libro==="compras"?"regla del proveedor":"regla del cliente"};
  const p=buscarPalabra(ruc,libro,`${d.desc||""} ${d.nombre||""}`);
  if(p)return {cuenta:p.cuenta,cc:p.valor||base,origen:`palabra «${p.palabra}»`};
  if(libro==="compras"){const t=ctaConf(ruc,"compras","tipo:"+rcTipo(d.tipo));if(t)return {cuenta:t,cc:base,origen:`regla del tipo ${rcTipo(d.tipo)}`}}
  return {cuenta:cta(ruc,libro,libro==="compras"?"gasto":"ingreso",usadas),cc:base,origen:"cuenta por defecto"};
}
const ERR_ES={"#N/A":"#N/D","#DIV/0!":"#¡DIV/0!","#VALUE!":"#¡VALOR!","#REF!":"#¡REF!","#NAME?":"#¿NOMBRE?","#NUM!":"#¡NUM!","#NULL!":"#¡NULO!"};

/* ---------- 4. Planilla: registro de planilla y provisión de beneficios sociales ----------
   Registro de planilla: con los conceptos del PLAME de cada trabajador.
     Debe: sueldos (oficina / operativa), movilidad por trabajador, vacaciones, gratificación y CTS pagadas
           contra su provisión (41x por trabajador) y aportes del empleador.
     Haber: AFP por AFP (anexo = RUC de la AFP), ONP, renta de 5ta y neto por trabajador (anexo = DNI).
   Beneficios sociales: con el cuadro PROVISIONES de la liquidación (provisión, no lo pagado).
     Gratificación + bonificación en una misma cuenta, CTS y vacaciones; haber por trabajador. */
const AFP_RUC={INTEGRA:"20157036794",PRIMA:"20510398158",PROFUTURO:"20142829551",HABITAT:"20551464971"};
const afpRuc=n=>{const t=nrm(n);for(const [k,v] of Object.entries(AFP_RUC))if(t.includes(k))return v;return ""};
const PL_VAC=/^(0114|0117|0118)$/,PL_GRATI=/^(04\d\d|0312|0313)$/,PL_AFP=/^(0601|0606|0608)$/;
const MES_TXT=p=>MESES_UI[+p.slice(4)-1].toUpperCase();
const plantillaTexto=(t,p)=>String(t).replace(/\{MES\}/g,MES_TXT(p)).replace(/\{AÑO\}|\{ANO\}|\{AAAA\}/g,p.slice(0,4)).replace(/\{MM\}/g,p.slice(4)).replace(/\{AA\}/g,p.slice(2,4));
/* columnas extra de la hoja de planilla: cuadro PROVISIONES, tipo de planilla y área */
function extrasPlanilla(a){
  const out={ok:false,porFila:{},cols:{}};
  if(!a||!a.wb||!a.hoja||!a.wb.Sheets[a.hoja])return out;
  const ws=a.wb.Sheets[a.hoja],rg=XLSX.utils.decode_range(ws["!ref"]||"A1");
  const txt=(r,c)=>{const x=ws[XLSX.utils.encode_cell({r,c})];return x?String(x.w??x.v??"").trim():""};
  let hr=-1;
  for(let r=rg.s.r;r<=Math.min(rg.e.r,40)&&hr<0;r++)for(let c=rg.s.c;c<=rg.e.c;c++){const t=nrm(txt(r,c));if(/^PROVISION (DE )?GRATI/.test(t)||t==="DNI"||/^N(RO|°|º)? ?(DE )?DOC/.test(t)){if(/^PROVISION/.test(t)||[...Array(rg.e.c+1).keys()].some(k=>/^PROVISION/.test(nrm(txt(r,k))))){hr=r;break}}}
  if(hr<0)return out;
  const busca=re=>{for(let c=rg.s.c;c<=rg.e.c;c++)if(re.test(nrm(txt(hr,c))))return c;return -1};
  const C={grati:busca(/^PROVISION (DE )?GRATI/),bonif:busca(/^PROVISION (DE )?BONIF/),cts:busca(/^PROVISION (DE )?CTS/),vac:busca(/^PROVISION (DE )?VACAC/),
    vacPag:busca(/^VACACIONES PAGADAS/),bbssPag:busca(/^(BBSS|BENEFICIOS SOCIALES) PAGAD/),total:busca(/^TOTAL PROVISION/),
    oficina:busca(/^PLANILLA (DE )?OFICINA$/),operativa:busca(/^PLANILLA (DE )?(OPERATIVA|OBRA)$/),area:busca(/^(AREA|CUENTA|CENTRO DE COSTO|C\.? ?COSTO|PROYECTO)$/)};
  out.cols=C;out.ok=C.grati>=0||C.cts>=0||C.vac>=0;out.fila=hr+1;
  const num=(r,c)=>{if(c<0)return {v:0};const x=ws[XLSX.utils.encode_cell({r,c})];if(!x||x.v==null||x.v==="")return {v:0};if(x.t==="e")return {v:0,err:ERR_ES[x.w]||x.w||"#N/D"};if(typeof x.v==="number")return {v:x.v};const s=String(x.v).trim();if(/^#/.test(s))return {v:0,err:s};const n=numVal(s);return {v:isNaN(n)?0:n}};
  for(const w of a.trabajadores){
    if(!w.fila)continue;const r=w.fila-1;const err=[];
    const g=k=>{const x=num(r,C[k]);if(x.err)err.push({col:XLSX.utils.encode_col(C[k]),titulo:txt(hr,C[k]),valor:x.err});return x.v};
    const lleno=c=>{const t=c>=0?txt(r,c):"";return t&&!/^-+$/.test(t)};
    out.porFila[w.fila]={grati:g("grati"),bonif:g("bonif"),cts:g("cts"),vac:g("vac"),vacPag:g("vacPag"),bbssPag:g("bbssPag"),total:g("total"),err,
      tipo:lleno(C.oficina)?"oficina":lleno(C.operativa)?"operativa":"",area:C.area>=0?txt(r,C.area):""};
  }
  return out;
}
function planillaDatos(){const a=ENGINE&&ENGINE.asientoPlanilla?ENGINE.asientoPlanilla():null;if(!a)return null;if(!a._x)a._x=extrasPlanilla(a);return a}
function asientosPlanillaV92(ruc,periodo,usadas,avisos,errores){
  const a=planillaDatos();if(!a||a.ruc!==ruc)return [];
  const sub=cta(ruc,"general","sub_planilla",usadas),X=a._x,P=planDe(ruc);
  const bbss=CON.plSub==="bbss";
  const A=(clave,def)=>{const c=ctaConf(ruc,"planilla",clave);if(c)return resolverCuenta(ruc,c);const d=CTA_DEF[ctaKey("planilla",clave)];if(d!=null){usadas.add(ctaKey("planilla",clave));return resolverCuenta(ruc,d)}usadas.add(ctaKey("planilla",def||"ingreso"));return resolverCuenta(ruc,CTA_DEF[ctaKey("planilla",def||"ingreso")])};
  const codCfg=c=>ctaConf(ruc,"planilla",c);
  const porTrab=(cuenta,def)=>{const x=P&&P.m.get(cuenta);return x?!!x.anexo:def};
  const ccBase=ctaConf(ruc,"general","centro_costo");
  const necesitaCC=cuenta=>{const x=P&&P.m.get(cuenta);return x?x.pide_cc:/^6/.test(cuenta)&&(!!ccBase||Object.keys(CCS.trab[ruc]||{}).length>0)};
  const ag=new Map(),sinCC=new Set();
  const add=(cuenta,dh,imp,w,forzarTrab,anexoFijo,glosad)=>{
    imp=+imp||0;if(Math.abs(imp)<0.0005)return;
    const trab=anexoFijo?false:porTrab(cuenta,!!forzarTrab);
    let cc="";if(dh==="D"&&necesitaCC(cuenta)){cc=(w&&ccTrab(ruc,w.doc))||ccBase;if(!cc)sinCC.add(cuenta)}
    const anexo=anexoFijo||(trab&&w?w.doc:"");
    const k=`${cuenta}|${dh}|${anexo}|${cc}`;const x=ag.get(k)||{cuenta,dh,imp:0,anexo,cc,glosad:glosad||(trab&&w?String(w.nombre).slice(0,30):"")};x.imp+=imp;ag.set(k,x);
  };
  const negativos=[];
  if(!bbss){
    for(const w of a.trabajadores){
      const ex=X.porFila[w.fila]||{};let ing=0,desc=0;
      const sueldo=ex.tipo==="oficina"?A("sueldo_oficina","ingreso"):ex.tipo==="operativa"?A("sueldo_operativa","ingreso"):A("ingreso");
      for(const l of w.lineas){
        const c=l.code,v=+l.a||0;if(Math.abs(v)<0.0005)continue;const conf=codCfg(c);
        if(/^08/.test(c)){const par=String(conf||CTA_DEF[ctaKey("planilla",c)]||CTA_DEF["planilla|08"]).split(">");if(!conf)usadas.add(ctaKey("planilla",CTA_DEF[ctaKey("planilla",c)]?c:"08"));add(resolverCuenta(ruc,par[0]),"D",v,w,false);add(resolverCuenta(ruc,par[1]||"4031"),"H",v,w,false);continue}
        if(/^0[67]/.test(c)){
          if(PL_AFP.test(c)){const cu=conf?resolverCuenta(ruc,conf):A("afp");const ar=afpRuc(w.pension);add(cu,"H",v,w,false,ar||String(w.pension||"AFP").slice(0,18).toUpperCase(),ar?"":"AFP");if(!ar)avisos.push(`AFP de ${w.nombre}: «${w.pension||"sin nombre"}» no se reconoce; se usa el nombre como anexo.`)}
          else if(c==="0605")add(conf?resolverCuenta(ruc,conf):A("0605"),"H",v,w,true);
          else if(c==="0607")add(conf?resolverCuenta(ruc,conf):A("0607"),"H",v,w,false);
          else if(/^07/.test(c))add(conf?resolverCuenta(ruc,conf):A("07"),"H",v,w,true);
          else add(conf?resolverCuenta(ruc,conf):A("06"),"H",v,w,false);
          desc+=v;continue;
        }
        let cu,trab=false;
        if(conf){cu=resolverCuenta(ruc,conf);trab=/^(14|41|0909)/.test(conf)}
        else if(PL_VAC.test(c)){cu=A("vac_pagada");trab=true}
        else if(PL_GRATI.test(c)){cu=A("grati_pagada");trab=true}
        else if(c==="0904"){cu=A("cts_pagada");trab=true}
        else if(c==="0909"){cu=A("0909");trab=true}
        else cu=sueldo;
        add(cu,"D",v,w,trab);ing+=v;
      }
      const n=ing-desc;
      if(n>0.004)add(A("neto"),"H",n,w,true);else if(n<-0.004)negativos.push(`${w.nombre}: los descuentos (${money(desc)}) superan los ingresos (${money(ing)})`);
    }
    if(negativos.length)errores.push(...negativos.map(t=>"Neto negativo · "+t));
    if(X.ok){const malas=a.trabajadores.filter(w=>X.porFila[w.fila]&&X.porFila[w.fila].err.length);if(malas.length)avisos.push(`El cuadro de PROVISIONES tiene errores (#N/D u otros) en ${malas.length} trabajador(es): ${malas.slice(0,3).map(w=>"fila "+w.fila).join(", ")}${malas.length>3?"…":""}. No afecta este asiento, pero tendrás que corregirlo para el de beneficios sociales.`)}
    if(!X.cols||X.cols.oficina<0)avisos.push("La hoja no tiene las columnas «Planilla oficina / operativa»: todos los sueldos van a la misma cuenta.");
  }else{
    if(!X.ok){errores.push("No encontré el cuadro «PROVISIONES» (Provisión grati, CTS, vacaciones) en la hoja de planilla de la liquidación.");return []}
    const gD=A("prov_grati"),cD=A("prov_cts"),vD=A("prov_vac"),gH=A("prov_grati_h"),cH=A("prov_cts_h"),vH=A("prov_vac_h");
    for(const w of a.trabajadores){
      const ex=X.porFila[w.fila];if(!ex)continue;
      if(ex.err.length){errores.push(`Fila ${w.fila} · ${w.nombre}: ${ex.err.map(e=>`${e.valor} en «${e.titulo}» (columna ${e.col})`).join(", ")}. Corrige la fórmula en la liquidación y vuelve a subirla.`);continue}
      if(ex.total<-0.004&&!CON.revisado[w.doc])errores.push({tipo:"negativo",doc:w.doc,txt:`Fila ${w.fila} · ${w.nombre}: total de provisiones negativo (${money(ex.total)}). Las vacaciones pagadas (${money(ex.vacPag)}) superan la provisión de vacaciones del mes (${money(ex.vac)}), así que su saldo de vacaciones por pagar queda negativo. Corrige la provisión en la liquidación, o marca «Revisado» si es correcto.`});
      const gr=ex.grati+ex.bonif,ct=ex.cts,va=ex.vac;
      for(const [d,h,v] of [[gD,gH,gr],[cD,cH,ct],[vD,vH,va]]){if(v<-0.004){errores.push(`Fila ${w.fila} · ${w.nombre}: provisión negativa (${money(v)}).`);continue}add(d,"D",v,w,false);add(h,"H",v,w,true)}
    }
  }
  for(const c of sinCC)errores.push(`La cuenta ${c} pide centro de costo: asígnalo a los trabajadores o elige uno por defecto.`);
  const fecha=ultimoDia(periodo);
  const glosa=plantillaTexto(ctaConf(ruc,"planilla",bbss?"glosa_bbss":"glosa")||(bbss?"PROV. BBSS {MES} {AÑO}":"PLANILLA {MES} {AÑO}"),periodo).slice(0,40);
  const ndoc=plantillaTexto(ctaConf(ruc,"planilla","ndoc")||"{MM}-{AAAA}",periodo).slice(0,20);
  const num=periodo.slice(4)+String(bbss?CON.numBbss:CON.num).padStart(4,"0");
  /* importes: se suman sin redondear y se redondea cada línea; la diferencia de céntimos se ajusta en el gasto más grande */
  for(const x of ag.values())x.imp=r2c(x.imp);for(const [k,x] of ag)if(!x.imp)ag.delete(k);
  {const dd=r2c([...ag.values()].reduce((s,x)=>s+(x.dh==="D"?x.imp:-x.imp),0));if(dd&&Math.abs(dd)<=0.05){const g=[...ag.values()].filter(x=>x.dh==="D"&&!x.anexo).sort((a,b)=>b.imp-a.imp)[0]||[...ag.values()].filter(x=>x.dh==="D").sort((a,b)=>b.imp-a.imp)[0];if(g)g.imp=r2c(g.imp-dd)}}
  const lineas=[...ag.values()].sort((x,y)=>(x.dh===y.dh?0:x.dh==="D"?-1:1)||String(x.cuenta).localeCompare(String(y.cuenta))||String(x.anexo).localeCompare(String(y.anexo)))
    .map(x=>lineaC({sub,num,fecha,glosa,cuenta:x.cuenta,anexo:x.anexo,cc:x.cc,dh:x.dh,imp:x.imp,tdoc:"PL",ndoc,fdoc:fecha,glosad:glosa.slice(0,30),ftc:fecha}));
  if(!lineas.length)return [];
  return [{clave:bbss?"B":"P",doc:bbss?`Provisión de beneficios sociales ${perLabel(periodo)}`:`Planilla ${perLabel(periodo)}`,nombre:`${a.trabajadores.length} trabajador(es) · ${a.archivo||""}`,lineas}];
}

/* ---------- 5. Lectura de comprobantes: XML (UBL de SUNAT), PDF, código QR y texto de imágenes ---------- */
const CPE_SERIE=/(?:^|[^A-Z0-9])((?:[FBE][A-Z0-9]{3})|(?:EB\d{2})|(?:\d{4}))\s?[-–—]\s?(\d{1,8})(?![\d.,])/;
const montoTxt=s=>{s=String(s||"").replace(/[^\d.,-]/g,"");if(!s)return NaN;if(/,\d{2}$/.test(s)&&!/\.\d{2}$/.test(s))s=s.replace(/\./g,"").replace(",",".");else s=s.replace(/,/g,"");return +s};
function fechaCpe(s){
  s=String(s||"");let m=s.match(/(\d{4})-(\d{2})-(\d{2})/);if(m)return `${m[3]}/${m[2]}/${m[1]}`;
  m=s.match(/(\d{1,2})\s?[\/.\-:]\s?(\d{1,2})\s?[\/.\-]\s?(\d{2,4})(?!\d)/);if(!m)return "";
  let [d,mo,y]=[+m[1],+m[2],m[3]];if(y.length===2)y="20"+y;if(d<1||d>31||mo<1||mo>12)return "";return `${p2(d)}/${p2(mo)}/${y}`;
}
const rucOk=r=>/^(10|15|16|17|20)\d{9}$/.test(r)&&rucValido(r);
const sinTildes=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase();
/* texto del comprobante (líneas) → datos */
function parseTextoCpe(lineas){
  const L=lineas.map(l=>String(l||"").replace(/\s+/g," ").trim()).filter(Boolean),U=L.map(sinTildes),T=U.join("\n");
  const d={tipo:"",serie:"",numero:"",fecha:"",fvenc:"",emisorRuc:"",emisorNombre:"",receptorDoc:"",receptorTipoDoc:"",receptorNombre:"",moneda:"PEN",base:NaN,igv:NaN,exonerado:0,inafecto:0,icbper:0,otros:0,total:NaN,desc:"",ref:null,detr:null,tc:0};
  const sinEsp=T.replace(/(?<=\b[A-Z]) (?=[A-Z]{2,}\b)/g,"");
  d.tipo=/NOTA DE CREDITO/.test(sinEsp)?"07":/NOTA DE DEBITO/.test(sinEsp)?"08":/RECIBO POR HONORARIOS/.test(sinEsp)?"02":/LIQUIDACION DE COMPRA/.test(sinEsp)?"04":/BOLETA/.test(sinEsp)?"03":/FACTURA/.test(sinEsp)?"01":/TICKET/.test(sinEsp)?"12":"";
  /* serie y número (el de la nota que modifica va aparte) */
  const iMod=U.findIndex(u=>/MODIFICA|REFERENCIA|AFECTADO/.test(u));
  for(let i=0;i<U.length;i++){if(iMod>=0&&i>=iMod&&i<=iMod+2)continue;const m=U[i].replace(/[|]/g," ").match(CPE_SERIE);if(m&&!/RUC|TEL|CTA|CCI|CUENTA|DNI/.test(U[i].slice(0,Math.max(0,U[i].indexOf(m[1])))) ){d.serie=m[1];d.numero=m[2];break}}
  if(d.serie){const otros=new Set();for(let i=0;i<U.length;i++){const m=U[i].replace(/[|]/g," ").match(CPE_SERIE);if(m&&m[1]===d.serie&&+m[2]!==+d.numero&&!(iMod>=0&&i>=iMod&&i<=iMod+3))otros.add(String(+m[2]))}if(otros.size)d.dudaNumero=[String(+d.numero),...otros].map(n=>d.serie+"-"+n)}
  if(iMod>=0){for(let i=iMod;i<=Math.min(iMod+3,U.length-1);i++){const m=U[i].replace(/\s?-\s?/g,"-").match(CPE_SERIE);if(m&&!(m[1]===d.serie&&m[2]===d.numero)){d.ref={tipo:/BOLETA/.test(U[i]+U[iMod])?"03":"01",serie:m[1],numero:m[2],fecha:fechaCpe(U[i].slice(U[i].indexOf(m[2])))};break}}}
  /* RUC: el primero es del emisor; el siguiente, del cliente */
  const rucs=[];for(const u of U)for(const m of u.matchAll(/(?<!\d)(\d{11})(?!\d)/g))if(rucOk(m[1])&&!rucs.includes(m[1]))rucs.push(m[1]);
  d.emisorRuc=rucs[0]||"";
  const iCli=(()=>{for(const re of [/SENOR/,/^CLIENTE\b/,/RAZON SOCIAL/,/ADQUIRI?ENTE/,/DOCUMENTO ?RUC/]){const i=U.findIndex(u=>re.test(u));if(i>=0)return i}return -1})();
  if(rucs[1])d.receptorDoc=rucs[1],d.receptorTipoDoc="6";
  else{const m=T.match(/(?:DNI|D\.N\.I\.?|DOC(?:UMENTO)?\.? ?(?:DE )?IDENTIDAD)\s*:?\s*(\d{8})(?!\d)/);if(m)d.receptorDoc=m[1],d.receptorTipoDoc="1"}
  /* nombres */
  const tipoPal=/\b(FACTURA|BOLETA|NOTA DE (CREDITO|DEBITO)|ELECTRONICA|DE VENTA|RECIBO)\b.*$/;
  const iRuc0=U.findIndex(u=>d.emisorRuc&&u.includes(d.emisorRuc));
  const cab=L.slice(0,Math.max(5,iRuc0>=0?iRuc0+1:6)).map(x=>sinTildes(x).replace(tipoPal,"").replace(/RUC.*$/,"").trim()).filter(x=>x.length>2&&!/^[\d\s.,-]+$/.test(x)&&!/^(AV|CAL|JR|CALLE|OTR|MZ|URB|PSJE|CARRETERA|TELEF)/.test(x));
  d.emisorNombre=(cab.find(x=>/\b(S\.?A\.?C|S\.?A\.?|E\.?I\.?R\.?L|S\.?R\.?L|SOCIEDAD|SAC|EIRL|SRL|S\.? ?A\.?A)\b/.test(x)&&x.length>5)||cab.find(x=>x.length>3)||"").replace(/[^A-Z0-9Ñ&.,\- ]/g,"").trim().slice(0,100);
  if(iCli>=0){
    const corte=/:|^(RUC|DNI|DIRECCION|FECHA|MONEDA|TIPO|AV\.|CAL\.|JR\.)|DOCUMENTO|EMISION/;
    const tras=sinTildes(L[iCli]).replace(/^.*?(SENOR\(?ES\)?|CLIENTE|RAZON SOCIAL|ADQUIRI?ENTE)\s*:?\s*/,"").replace(/\b(RUC|DNI|FECHA)\b.*$/,"").trim();
    const antes=[],despues=[];
    if(/SENOR/.test(U[iCli])){for(let i=iCli-1;i>=Math.max(0,iCli-2)&&!corte.test(U[i]);i--)antes.unshift(U[i])}
    for(let i=iCli+1;i<=Math.min(U.length-1,iCli+2)&&!corte.test(U[i]);i++)despues.push(U[i]);
    d.receptorNombre=[...antes,tras,...despues].filter(x=>x&&!/^[:.\-]+$/.test(x)&&!/^\d+$/.test(x)).join(" ").replace(/^[^A-Z0-9]+/,"").replace(/\s+/g," ").trim().slice(0,100)}
  /* fechas */
  const anio=new Date().getFullYear(),plaus=f=>{const y=+String(f).slice(6);return y>=anio-4&&y<=anio+1};
  const cands=[];const fe=T.match(/(?:FECHA DE EMISION|F\. ?EMISION|FECHA EMISION|EMISION|FECHA)\s*:?\s*(\d{1,2}\s?[\/.\-:]\s?\d{1,2}\s?[\/.\-]\s?\d{2,4}|\d{4}-\d{2}-\d{2})/);if(fe)cands.push(fechaCpe(fe[1]));
  for(const m of T.matchAll(/\d{1,2}\s?[\/.\-:]\s?\d{1,2}\s?[\/.\-]\s?\d{2,4}(?!\d)|\d{4}-\d{2}-\d{2}/g))cands.push(fechaCpe(m[0]));
  d.fecha=cands.find(f=>f&&plaus(f))||"";
  const iVen=U.findIndex(u=>/VENC/.test(u));if(iVen>=0){for(let i=iVen;i<Math.min(U.length,iVen+3);i++){const f=fechaCpe(U[i].replace(/^.*?VENC[^0-9]*/,""));if(f){d.fvenc=f;break}}}
  d.moneda=/DOLAR|US\$|\bUSD\b/.test(T)?"USD":"PEN";
  const tcm=T.match(/TIPO DE CAMBIO\s*:?\s*S?\/?\s*(\d\.\d{2,4})/);if(tcm)d.tc=+tcm[1];
  /* importes: la última línea que tiene el rótulo y un monto con 2 decimales */
  const AMT=/(-?\d{1,3}(?:[,]\d{3})*(?:\.\d{2})|-?\d+\.\d{2})(?!\d)/;
  const ult=(re,excl)=>{let v=NaN;for(const u of U){if(!re.test(u)||(excl&&excl.test(u)))continue;const tras=u.slice(u.search(re));const m=tras.replace(/(\d)\s+(\d{3}\.\d{2})/g,"$1$2").match(AMT);if(m)v=montoTxt(m[1])}return v};
  const vv=ult(/VALOR (DE )?VENTA/,/GRATUITA/),og=ult(/OP\.? ?GRAVAD|OPERACION(ES)? GRAVAD|GRAVADO|GRAVADA/),st=ult(/SUB ?TOTAL/);
  d.base=!isNaN(vv)?vv:!isNaN(og)?og:st;
  d.igv=ult(/\bI\.? ?G\.? ?V\b|\bIGV\b/,/INCLUYE IGV|SIN IGV/);
  const ex=ult(/EXONERAD/),ia=ult(/INAFECT/),ic=ult(/ICBPER/);d.exonerado=isNaN(ex)?0:ex;d.inafecto=isNaN(ia)?0:ia;d.icbper=isNaN(ic)?0:ic;
  d.total=ult(/IMPORTE TOTAL/,/LETRAS|SON:/);if(isNaN(d.total))d.total=ult(/TOTAL A PAGAR|TOTAL A COBRAR/);if(isNaN(d.total))d.total=ult(/^TOTA ?L\b|\bTOTAL\b/,/DESCUENTO|AHORRO|ITEMS|ARTICULOS|SUB ?TOTAL|GRAVAD|INAFECT|EXONER/);
  /* detracción */
  if(/DETRACCION/.test(T)){const mm=T.match(/MONTO (DE LA )?DETRACCION\s*:?\s*S?\/?\s*([\d,]+\.\d{2})/),pp=T.match(/PORCENTAJE (DE )?DETRACCION\s*:?\s*(\d+(?:\.\d+)?)|DETRACCION\s*(\d{1,2})\s*%/),bs=T.match(/BIEN O SERVICIO\s*:?\s*(\d{3})/);
    d.detr={monto:mm?montoTxt(mm[2]):0,pct:pp?+(pp[2]||pp[3]):0,cod:bs?bs[1]:""}}
  /* descripción: líneas entre el título «Descripción» y el bloque de totales */
  const iD=U.findIndex(u=>/DESCRIPCION|DESCRIP\b|DETALLE/.test(u)),iT=U.findIndex((u,i)=>i>iD&&/SUB ?TOTAL|OP\.? ?GRAV|VALOR VENTA|^TOTAL|IMPORTE TOTAL|EXONERADO/.test(u));
  if(iD>=0){d.desc=L.slice(iD+1,iT>iD?iT:iD+4).map(x=>x.replace(/\[[\d.,]+\]/g,"").replace(/\b\d+[.,]\d+\b/g,"").replace(/\b(UNIDAD|UNIDADES|KILOGRAMO|KG|NIU|ZZ|GAL)\b/gi,"").replace(/\s+/g," ").trim()).filter(x=>x.length>2).slice(0,3).join(" · ").slice(0,120)}
  /* cuadrar: base + IGV + no gravado = total */
  const ng=r2c(d.exonerado+d.inafecto);
  if(isNaN(d.igv)&&!isNaN(d.base)&&!isNaN(d.total))d.igv=r2c(d.total-d.base-ng-d.icbper);
  if(isNaN(d.base)&&!isNaN(d.igv)&&!isNaN(d.total))d.base=r2c(d.total-d.igv-ng-d.icbper);
  if(!isNaN(d.base)&&!isNaN(d.igv)&&!isNaN(d.total)&&Math.abs(d.base+d.igv+ng+d.icbper-d.total)>0.05&&!d.igv&&Math.abs(d.base-d.total)<0.05&&!ng){d.exonerado=d.base;d.base=0}
  if(d.serie&&/^[FBE]/.test(d.serie)&&/\d/.test(d.serie.slice(1)))d.serie=d.serie[0]+d.serie.slice(1).replace(/O/g,"0").replace(/[IL]/g,"1");
  return d;
}
/* QR de la representación impresa: RUC|TIPO|SERIE|NÚMERO|IGV|TOTAL|FECHA|TIPO DOC|NÚMERO DOC|… */
function parseQrCpe(s){
  const p=String(s||"").split("|").map(x=>x.trim());if(p.length<7||!/^\d{11}$/.test(p[0])||!/^\d{2}$/.test(p[1])||!/^[A-Z0-9]{4}$/i.test(p[2])||!/^\d{1,8}$/.test(p[3]))return null;
  const igv=montoTxt(p[4]),total=montoTxt(p[5]);
  return {emisorRuc:p[0],tipo:p[1],serie:p[2].toUpperCase(),numero:String(+p[3]),igv:isNaN(igv)?0:igv,total:isNaN(total)?NaN:total,fecha:fechaCpe(p[6]),receptorTipoDoc:p[7]||"",receptorDoc:p[8]||""};
}
/* XML UBL 2.1 de SUNAT (factura, boleta, nota de crédito o débito) */
function parseXmlCpe(texto){
  const doc=new DOMParser().parseFromString(texto,"application/xml");if(doc.getElementsByTagName("parsererror").length)throw new Error("XML mal formado");
  const raiz=doc.documentElement,tag=raiz.localName;if(!/^(Invoice|CreditNote|DebitNote)$/.test(tag))return null;
  const kids=(el,n)=>[...el.children].filter(x=>x.localName===n);
  const uno=(el,...ruta)=>{let x=el;for(const n of ruta){if(!x)return null;x=kids(x,n)[0]||null}return x};
  const tx=(el,...ruta)=>{const x=uno(el,...ruta);return x?x.textContent.trim():""};
  const parte=n=>{const p=uno(raiz,n,"Party");if(!p)return {};const id=uno(p,"PartyIdentification","ID");return {doc:id?id.textContent.trim():"",tipoDoc:id?(id.getAttribute("schemeID")||""):"",nombre:tx(p,"PartyLegalEntity","RegistrationName")||tx(p,"PartyName","Name")}};
  const emi=parte("AccountingSupplierParty"),rec=parte("AccountingCustomerParty");
  const [serie,numero]=tx(raiz,"ID").split("-");
  const d={tipo:tag==="CreditNote"?"07":tag==="DebitNote"?"08":(tx(raiz,"InvoiceTypeCode")||"01"),serie:(serie||"").toUpperCase(),numero:String(+numero||numero||""),fecha:fechaCpe(tx(raiz,"IssueDate")),fvenc:fechaCpe(tx(raiz,"DueDate")||tx(raiz,"PaymentMeans","PaymentDueDate")),
    emisorRuc:emi.doc,emisorNombre:emi.nombre,receptorDoc:rec.doc,receptorTipoDoc:rec.tipoDoc,receptorNombre:rec.nombre,moneda:(tx(raiz,"DocumentCurrencyCode")||"PEN").toUpperCase(),
    base:0,igv:0,exonerado:0,inafecto:0,icbper:0,isc:0,otros:0,total:NaN,desc:"",ref:null,detr:null,tc:0};
  const tt=kids(raiz,"TaxTotal")[0];
  if(tt)for(const st of kids(tt,"TaxSubtotal")){const id=tx(st,"TaxCategory","TaxScheme","ID"),base=+tx(st,"TaxableAmount")||0,imp=+tx(st,"TaxAmount")||0;
    if(id==="1000"){d.base=r2c(d.base+base);d.igv=r2c(d.igv+imp)}else if(id==="9997")d.exonerado=r2c(d.exonerado+base);else if(id==="9998")d.inafecto=r2c(d.inafecto+base);else if(id==="7152")d.icbper=r2c(d.icbper+imp);else if(id==="2000")d.isc=r2c(d.isc+imp);else if(id==="9999")d.otros=r2c(d.otros+imp)}
  const mt=uno(raiz,"LegalMonetaryTotal")||uno(raiz,"RequestedMonetaryTotal");if(mt){d.total=+tx(mt,"PayableAmount");if(!tt)d.base=+tx(mt,"LineExtensionAmount")||0}
  const lineas=[...raiz.children].filter(x=>/^(InvoiceLine|CreditNoteLine|DebitNoteLine)$/.test(x.localName));
  d.desc=lineas.map(l=>tx(l,"Item","Description")).filter(Boolean).slice(0,3).join(" · ").slice(0,120);
  const br=uno(raiz,"BillingReference","InvoiceDocumentReference");if(br){const [s2,n2]=tx(br,"ID").split("-");d.ref={tipo:tx(br,"DocumentTypeCode")||(/^B/.test(s2||"")?"03":"01"),serie:(s2||"").toUpperCase(),numero:String(+n2||n2||""),fecha:fechaCpe(tx(br,"IssueDate"))}}
  for(const pt of kids(raiz,"PaymentTerms")){if(/detrac/i.test(tx(pt,"ID"))){d.detr={cod:tx(pt,"PaymentMeansID"),pct:+tx(pt,"PaymentPercent")||0,monto:+tx(pt,"Amount")||0}}}
  return d;
}

/* ---------- 6. Cargar comprobantes: PDF, XML, imágenes, ZIP, SIRE y registros de facturadoras ----------
   Todo se lee en el navegador; los archivos no se envían a ningún servicio (a SUNAT solo va la consulta de validez). */
const LIB_URL={pdf:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",pdfWorker:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
  qr:"https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js",ocr:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
  ocrWorker:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",ocrCore:"https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",ocrLang:"https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa/4.0.0_best_int"};
const _libs={};
function cargarLib(clave,global){
  if(window[global])return Promise.resolve(window[global]);if(_libs[clave])return _libs[clave];
  _libs[clave]=new Promise((ok,ko)=>{const s=document.createElement("script");s.src=LIB_URL[clave];s.async=true;const t=setTimeout(()=>{delete _libs[clave];ko(new Error("tiempo agotado"))},45000);
    s.onload=()=>{clearTimeout(t);window[global]?ok(window[global]):(delete _libs[clave],ko(new Error("no disponible")))};s.onerror=()=>{clearTimeout(t);delete _libs[clave];ko(new Error("no se pudo descargar"))};document.head.appendChild(s)});
  return _libs[clave];
}
async function lineasDePdf(buf){
  const pdfjs=await cargarLib("pdf","pdfjsLib");pdfjs.GlobalWorkerOptions.workerSrc=LIB_URL.pdfWorker;
  const doc=await pdfjs.getDocument({data:buf,isEvalSupported:false}).promise;const out=[];
  for(let p=1;p<=Math.min(doc.numPages,3);p++){
    const tc=await (await doc.getPage(p)).getTextContent();
    const items=tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width||0})).sort((a,b)=>b.y-a.y||a.x-b.x);
    const filas=[];for(const it of items){const f=filas.find(r=>Math.abs(r.y-it.y)<=2.5);if(f)f.it.push(it);else filas.push({y:it.y,it:[it]})}
    filas.sort((a,b)=>b.y-a.y);
    for(const f of filas){f.it.sort((a,b)=>a.x-b.x);let t="",fin=null;for(const i of f.it){if(fin!=null){const g=i.x-fin;t+=g>12?"   ":g>1.5?" ":""}t+=i.s;fin=i.x+i.w}out.push(t)}
  }
  return out;
}
/* imagen: primero el código QR (datos exactos); si no se puede leer, el texto (OCR) */
function contrasteImg(d,umbral){
  const n=d.length/4,lum=new Uint8ClampedArray(n);for(let i=0;i<n;i++)lum[i]=(d[4*i]*299+d[4*i+1]*587+d[4*i+2]*114)/1000;
  const h=new Array(256).fill(0);for(const v of lum)h[v]++;let a=0,b=255,c=0;for(;a<255&&(c+=h[a])<n*0.02;a++);c=0;for(;b>0&&(c+=h[b])<n*0.02;b--);
  const out=new Uint8ClampedArray(d.length);
  for(let i=0;i<n;i++){let v=(lum[i]-a)*255/Math.max(1,b-a);v=v<0?0:v>255?255:v;if(umbral)v=v<128?0:255;out[4*i]=out[4*i+1]=out[4*i+2]=v;out[4*i+3]=255}
  return out;
}
function lienzo(img,top,alto,ancho){const sh=Math.round(img.height*alto),sy=Math.round(img.height*top),esc=ancho/img.width,c=document.createElement("canvas");c.width=ancho;c.height=Math.max(1,Math.round(sh*esc));const x=c.getContext("2d",{willReadFrequently:true});x.drawImage(img,0,sy,img.width,sh,0,0,c.width,c.height);return c}
async function leerQr(img){
  const jsQR=await cargarLib("qr","jsQR");
  const intentos=[{top:0,h:1,w:1000}];for(const win of [0.2,0.28,0.36])for(let top=0.25;top<=1-win+0.001;top+=win/3)for(const w of [900,1300])intentos.push({top,h:win,w});
  for(const t of intentos)for(const modo of ["norm","thr"]){
    const c=lienzo(img,t.top,t.h,Math.min(t.w,Math.max(400,img.width*2)));const x=c.getContext("2d");const id=x.getImageData(0,0,c.width,c.height);
    const r=jsQR(contrasteImg(id.data,modo==="thr"),c.width,c.height,{inversionAttempts:"dontInvert"});
    if(r&&r.data){const q0=parseQrCpe(r.data);if(q0)return q0}
  }
  return null;
}
let _ocr=null;
async function ocrWorker(){if(_ocr)return _ocr;const T=await cargarLib("ocr","Tesseract");_ocr=await T.createWorker("spa",1,{workerPath:LIB_URL.ocrWorker,corePath:LIB_URL.ocrCore,langPath:LIB_URL.ocrLang,gzip:true});return _ocr}
async function leerOcr(img){
  const w=await ocrWorker();const pre=c=>{const x=c.getContext("2d");const id=x.getImageData(0,0,c.width,c.height);id.data.set(contrasteImg(id.data,false));x.putImageData(id,0,0);return c};
  const a=(await w.recognize(pre(lienzo(img,0,1,1000)))).data.text,b=(await w.recognize(pre(lienzo(img,0,0.22,1800)))).data.text;
  return (a+"\n"+b).split(/\r?\n/);
}
/* comprobante leído → documento de la página */
let _docSeq=0;
function docNuevo(o){
  const d={id:"D"+(++_docSeq),archivo:"",fuente:"",tipo:"",serie:"",numero:"",fecha:"",fvenc:"",emisorRuc:"",emisorNombre:"",receptorDoc:"",receptorTipoDoc:"",receptorNombre:"",moneda:"PEN",tc:0,
    base:0,igv:0,exonerado:0,inafecto:0,icbper:0,isc:0,otros:0,total:0,desc:"",ref:null,detr:null,anulado:false,...o};
  for(const k of ["base","igv","exonerado","inafecto","icbper","isc","otros","total"])d[k]=isNaN(+d[k])?0:r2c(+d[k]);
  d.serie=String(d.serie||"").toUpperCase().replace(/\s+/g,"");d.numero=String(d.numero||"").replace(/^0+(?=\d)/,"");d.tipo=rcTipo(d.tipo);
  return d;
}
function revisarDoc(d,libro,ruc){
  const p=[];
  if(!d.tipo)p.push("Falta el tipo de comprobante");if(!d.serie||!d.numero)p.push("Falta la serie o el número");if(!d.fecha)p.push("Falta la fecha de emisión");
  if(!d.total)p.push("Falta el importe total");
  if(d.dudaNumero&&d.dudaNumero.length>1)p.push(`El número no se lee claro en la foto (${d.dudaNumero.slice(0,3).join(" o ")}): confírmalo`);
  const ng=r2c(d.exonerado+d.inafecto+d.icbper+d.isc+d.otros);if(d.total&&Math.abs(r2c(d.base+d.igv+ng)-d.total)>0.05)p.push(`Base + IGV + no gravado (${money(d.base+d.igv+ng)}) no suma el total (${money(d.total)})`);
  if(d.base&&d.igv&&Math.abs(d.igv-d.base*0.18)>Math.max(0.1,d.base*0.005)&&Math.abs(d.igv-d.base*0.10)>Math.max(0.1,d.base*0.005))p.push(`El IGV (${money(d.igv)}) no es el 18 % ni el 10 % de la base`);
  const emi=libro==="compras"?d.emisorRuc:ruc,otro=libro==="compras"?d.receptorDoc:d.emisorRuc;
  if(libro==="compras"){if(!rucOk(d.emisorRuc))p.push("Falta el RUC del proveedor (o no es válido)");if(ruc&&d.receptorDoc&&d.receptorDoc!==ruc)p.push(`El comprobante está a nombre de otro RUC (${d.receptorDoc}), no de la empresa`)}
  else{if(ruc&&d.emisorRuc&&d.emisorRuc!==ruc)p.push(`Lo emitió otro RUC (${d.emisorRuc}): no es una venta de la empresa`);if(!d.receptorDoc&&d.tipo==="01")p.push("Falta el RUC del cliente")}
  d.problemas=p;d.emisor=emi;d.otro=otro;return d;
}
async function leerUnArchivo(nombre,blob,libro){
  const ext=(nombre.split(".").pop()||"").toLowerCase();
  if(ext==="zip"){const zip=await JSZip.loadAsync(await blob.arrayBuffer());const out=[];for(const f of Object.values(zip.files)){if(f.dir||/^__MACOSX|\/\./.test(f.name))continue;const b=await f.async("blob");out.push(...await leerUnArchivo(f.name.split("/").pop(),b,libro))}return out}
  if(ext==="xml"){const d0=parseXmlCpe(await blob.text());if(!d0)return [{archivo:nombre,omitido:"no es una factura, boleta ni nota (puede ser la constancia de SUNAT)"}];return [docNuevo({...d0,archivo:nombre,fuente:"xml",confianza:"exacto"})]}
  if(ext==="pdf"){const L=await lineasDePdf(await blob.arrayBuffer());const d0=parseTextoCpe(L);if(!d0.serie&&!d0.emisorRuc)return [{archivo:nombre,omitido:L.length?"no parece un comprobante (no tiene serie, número ni RUC)":"es una imagen escaneada sin texto: súbela como foto (JPG o PNG)"}];return [docNuevo({...d0,archivo:nombre,fuente:"pdf",confianza:"leido"})]}
  if(/^(jpe?g|png|webp|bmp)$/.test(ext)){
    const img=await createImageBitmap(blob);let qr=null;try{qr=await leerQr(img)}catch(e){qr=null}
    let t=null;try{t=parseTextoCpe(await leerOcr(img))}catch(e){t=null}
    if(!qr&&!t)return [{archivo:nombre,omitido:"no se pudo leer la imagen"}];
    const d0={...(t||{}),...(qr||{})};
    if(qr){const ex=t?t.exonerado||0:0,ia=t?t.inafecto||0:0,cuadraOcr=t&&!isNaN(t.base)&&Math.abs((t.base||0)+qr.igv+ex+ia-qr.total)<0.06;
      if(cuadraOcr){d0.base=t.base;d0.exonerado=ex;d0.inafecto=ia}else if(qr.igv>0){d0.base=r2c(qr.total-qr.igv);d0.exonerado=0;d0.inafecto=0}else{d0.base=0;d0.inafecto=0;d0.exonerado=qr.total}}
    return [docNuevo({...d0,archivo:nombre,fuente:qr?"qr":"ocr",confianza:qr?"exacto":"revisar"})];
  }
  if(/^(xlsx|xls|csv|txt)$/.test(ext)){
    let wb;if(ext==="csv"||ext==="txt"){let tx=await blob.text();if(tx.includes("�"))tx=new TextDecoder("windows-1252").decode(await blob.arrayBuffer());wb=XLSX.read(tx.replace(/^﻿/,""),{type:"string",raw:true})}
    else wb=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:"array",cellDates:true});
    return leerRegistroDocs(wb,nombre,libro);
  }
  return [{archivo:nombre,omitido:"formato no reconocido (sube PDF, XML, JPG, PNG, ZIP, Excel o CSV)"}];
}
/* registros: SIRE (propuesta de compras o ventas) y reportes de facturadoras */
const REG_CAMPOS=[["fecha","Fecha de emisión",true],["tipo","Tipo de comprobante",false],["serie","Serie (o serie-número juntos)",true],["numero","Número (si va en otra columna)",true],["docTipo","Tipo de documento del cliente/proveedor",false],["doc","RUC o DNI del cliente/proveedor",false],["nombre","Razón social",false],
  ["moneda","Moneda",false],["tc","Tipo de cambio",false],["base","Base imponible (gravada)",false],["igv","IGV",false],["exonerado","Exonerado",false],["inafecto","Inafecto",false],["icbper","ICBPER",false],["total","Importe total",true],["estado","Estado (anulado)",false],["desc","Descripción",false],
  ["fref","Fecha del comprobante que modifica",false],["tref","Tipo del comprobante que modifica",false],["sref","Serie del comprobante que modifica",false],["nref","Número del comprobante que modifica",false]];
const REG_SIN={fecha:/^(FECHA DE EMISION|FECHA EMISION|F\. ?EMISION|FEC\.? ?EMISION|FECHA)$/,tipo:/^(TIPO CP\/DOC\.?|TIPO DE COMPROBANTE|TIPO COMPROBANTE|TIPO CP|TIPO DOC(UMENTO)?|COD\.? ?TIPO|TIPO)$/,serie:/^(SERIE DEL CDP|SERIE|SERIE CP)$/,
  numero:/^(NRO CP O DOC\.? NRO INICIAL \(RANGO\)|NUMERO|NRO\.?|N°|NRO CP|NUMERO CP|CORRELATIVO|NUMERO DE COMPROBANTE)$/,docTipo:/^(TIPO DOC IDENTIDAD|TIPO DOC\.? CLIENTE|TIPO DE DOCUMENTO DE IDENTIDAD|TIPO DOC\.? IDENT\.?)$/,
  doc:/^(NRO DOC IDENTIDAD|NUMERO DOC(UMENTO)? IDENTIDAD|RUC CLIENTE|DOC\.? CLIENTE|RUC\/DNI|NRO\.? DOC(UMENTO)?|RUC O DNI|NUMERO DE DOCUMENTO|DOCUMENTO CLIENTE|RUC PROVEEDOR)$/,
  nombre:/^(APELLIDOS NOMBRES\/ ?RAZON +SOCIAL|RAZON SOCIAL|CLIENTE|DENOMINACION|NOMBRE O RAZON SOCIAL|NOMBRE|PROVEEDOR|APELLIDOS Y NOMBRES)$/,moneda:/^(MONEDA|COD\.? MONEDA)$/,tc:/^(TIPO( DE)? CAMBIO|T\.? ?C\.?)$/,
  base:/^(BI GRAVADA|BI GRAVADO DG|BASE IMPONIBLE|OP\.? GRAVADA|GRAVADO|GRAVADA|VALOR VENTA|SUB ?TOTAL|BASE)$/,igv:/^(IGV \/ IPM|IGV \/ IPM DG|IGV|I\.G\.V\.?)$/,exonerado:/^(MTO EXONERADO|EXONERADO|OP\.? EXONERADA)$/,inafecto:/^(MTO INAFECTO|INAFECTO|OP\.? INAFECTA|VALOR ADQ\.? NG)$/,
  icbper:/^ICBPER$/,total:/^(TOTAL CP|IMPORTE TOTAL|TOTAL|MONTO TOTAL|TOTAL A PAGAR)$/,estado:/^(ESTADO|EST\.? COMP\.?|SITUACION|ESTADO SUNAT)$/,desc:/^(DESCRIPCION|DETALLE|PRODUCTO|CONCEPTO|GLOSA)$/,
  fref:/^FECHA EMISION DOC MODIFICADO$/,tref:/^TIPO CP MODIFICADO$/,sref:/^SERIE CP MODIFICADO$/,nref:/^NRO CP MODIFICADO$/};
function leerRegistroDocs(wb,nombre,libro,mapaForzado){
  const ruc=CTX.ruc;const out=[];
  for(const n of wb.SheetNames){
    if(mapaForzado&&mapaForzado._hoja!=null&&n!==mapaForzado._hoja)continue;
    const aoa=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:null});
    let hr=-1,cols={},mejor=-1,mejorN=0;
    for(let i=0;i<Math.min(aoa.length,30);i++){const L=(aoa[i]||[]).map(v=>nrm(v));if(L.filter(Boolean).length<4)continue;
      const nTxt=(aoa[i]||[]).filter(v=>typeof v==="string"&&/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(v)&&!/^\s*[A-Z0-9]{4}-\d+\s*$/.test(v)).length;if(nTxt>mejorN&&nTxt>=4){mejor=i;mejorN=nTxt}
      const c={};for(const [k] of REG_CAMPOS){const j=L.findIndex((t,ix)=>REG_SIN[k].test(t)&&!Object.values(c).includes(ix));if(j>=0)c[k]=j}
      if(c.fecha!=null&&c.total!=null&&(c.serie!=null||c.numero!=null)){hr=i;cols=c;break}}
    if(hr<0&&mejor>=0&&!mapaForzado){/* títulos que no reconozco: uso la fila con más textos y pido asignar columnas (o uso un formato guardado) */
      const cab0=(aoa[mejor]||[]).map(v=>String(v??"").trim()),f0=cab0.map(nrm).filter(Boolean).join("|").slice(0,500);
      if((FMT_REG.porRuc[ruc]||{})[f0]||aoa.length>mejor+1){hr=mejor;const L=cab0.map(nrm);for(const [k] of REG_CAMPOS){const j=L.findIndex((t,ix)=>t&&REG_SIN[k].test(t)&&!Object.values(cols).includes(ix));if(j>=0)cols[k]=j}}}
    if(mapaForzado&&mapaForzado._fila!=null){hr=mapaForzado._fila;cols={}}
    if(hr<0)continue;
    const cab=(aoa[hr]||[]).map(v=>String(v??"").trim()),firma=cab.map(nrm).filter(Boolean).join("|").slice(0,500);
    const guardado=((FMT_REG.porRuc[ruc]||{})[firma]||{}).mapa;const mapa=mapaForzado||guardado;
    if(mapa)for(const [k,v] of Object.entries(mapa)){if(k[0]==="_")continue;const j=cab.indexOf(v);if(j>=0)cols[k]=j;else if(v==="")delete cols[k]}
    const sire=cab.some(t=>/^CAR SUNAT$/i.test(t));
    if(sire){/* en la propuesta del SIRE la primera columna es el RUC de la empresa: el cliente/proveedor está en «Nro Doc Identidad» */
      const L=cab.map(nrm);const nd=L.indexOf("NRO DOC IDENTIDAD");if(nd>=0)cols.doc=nd;const nm=L.lastIndexOf(L.find(t=>/^APELLIDOS NOMBRES\/ ?RAZON +SOCIAL$/.test(t)));if(nm>=0)cols.nombre=nm;
      const extra=(re)=>L.map((t,i)=>re.test(t)?i:-1).filter(i=>i>=0);cols._baseExtra=extra(/^BI GRAVADO (DGNG|DNG)$/);cols._igvExtra=extra(/^IGV \/ IPM (DGNG|DNG)$/);}
    const faltan=REG_CAMPOS.filter(([k,,req])=>req&&cols[k]==null&&!(k==="serie"&&cols.numero!=null)&&!(k==="numero"&&cols.serie!=null)).map(([k])=>k);
    if(faltan.length&&!mapaForzado){out.push({archivo:nombre,omitido:"",mapear:{hoja:n,fila:hr,archivo:nombre,cab,cols,firma,faltan,wb,libro}});continue}
    const g=(r,k)=>cols[k]!=null?r[cols[k]]:null;const filas=new Map();let nFilas=0;
    for(let i=hr+1;i<aoa.length;i++){
      const r=aoa[i]||[];const fecha=fechaTxt(g(r,"fecha"))||fechaCpe(g(r,"fecha"));let serie=String(g(r,"serie")??"").trim().toUpperCase(),numero=String(g(r,"numero")??"").trim();
      if(!numero&&/-/.test(serie)){[serie,numero]=serie.split("-")}else if(/^[A-Z0-9]{4}\s?-\s?\d+$/.test(numero)&&!serie){[serie,numero]=numero.split("-").map(s=>s.trim())}
      const total=numVal(g(r,"total"));if(!fecha||!serie||!numero||!/\d/.test(numero))continue;nFilas++;
      let tipo=String(g(r,"tipo")??"").trim();const tn=nrm(tipo);tipo=/^\d{1,2}$/.test(tipo)?tipo.padStart(2,"0"):/CREDITO/.test(tn)?"07":/DEBITO/.test(tn)?"08":/BOLETA/.test(tn)?"03":/FACTURA/.test(tn)?"01":/^B/.test(serie)?"03":"01";
      const k=`${tipo}|${serie}|${+numero||numero}`;const prev=filas.get(k);
      const base=numVal(g(r,"base"))+(cols._baseExtra||[]).reduce((s,j)=>s+numVal(r[j]),0),igv=numVal(g(r,"igv"))+(cols._igvExtra||[]).reduce((s,j)=>s+numVal(r[j]),0);
      const est=nrm(g(r,"estado"));const mon=nrm(g(r,"moneda"));
      const doc=String(g(r,"doc")??"").replace(/\.0+$/,"").trim();
      const x={tipo,serie,numero,fecha,base,igv,exonerado:numVal(g(r,"exonerado")),inafecto:numVal(g(r,"inafecto")),icbper:numVal(g(r,"icbper")),total,moneda:/USD|DOLAR|^US/.test(mon)?"USD":"PEN",tc:numVal(g(r,"tc"))>1.2?numVal(g(r,"tc")):0,
        desc:String(g(r,"desc")??"").trim(),anulado:/ANUL|BAJA/.test(est),docTipo:String(g(r,"docTipo")??"").trim(),doc,nombre:String(g(r,"nombre")??"").replace(/\s+/g," ").trim(),
        ref:g(r,"nref")?{tipo:String(g(r,"tref")??"01").padStart(2,"0"),serie:String(g(r,"sref")??"").trim(),numero:String(g(r,"nref")??"").trim(),fecha:fechaTxt(g(r,"fref"))||""}:null};
      if(prev){for(const c of ["base","igv","exonerado","inafecto","icbper","total"])prev[c]=r2c(prev[c]+x[c]);if(x.desc&&!prev.desc.includes(x.desc))prev.desc=(prev.desc+" · "+x.desc).slice(0,120)}
      else filas.set(k,x);
    }
    for(const x of filas.values()){
      if(Math.abs(x.total)<0.005&&!x.anulado&&Math.abs(x.base)+Math.abs(x.igv)<0.005)x.anulado=true;
      const neg=x.tipo==="07"||x.total<0;for(const c of ["base","igv","exonerado","inafecto","icbper","total"])x[c]=Math.abs(x[c]);
      const o=libro==="compras"?{emisorRuc:x.doc,emisorNombre:x.nombre,receptorDoc:ruc}:{emisorRuc:ruc,receptorDoc:x.doc,receptorTipoDoc:x.docTipo,receptorNombre:x.nombre};
      out.push(docNuevo({...x,...o,archivo:nombre,fuente:sire?"sire":"registro",confianza:"exacto",negativo:neg,filasAgrupadas:nFilas>filas.size}));
    }
    if(filas.size)break;
  }
  if(!out.length)out.push({archivo:nombre,omitido:"no encontré la fila de títulos (fecha, serie, número e importe total)"});
  return out;
}
/* lee varios archivos y los agrega a la lista de la pestaña */
async function cargarComprobantes(files,libro){
  const ruc=CTX.ruc;if(!/^\d{11}$/.test(ruc)){aviso("Elige primero la empresa en la barra de arriba");return}
  const C=CON.docs[libro]||(CON.docs[libro]={ruc,lista:[],omitidos:[],mapear:null});if(C.ruc!==ruc){C.ruc=ruc;C.lista=[];C.omitidos=[]}
  CON.leyendo={libro,hechos:0,total:files.length};renderConcar();
  for(const f of files){
    try{const r=await leerUnArchivo(f.name,f,libro);for(const x of r){if(x.mapear){C.mapear={...x.mapear,paquete:f.name};continue}if(x.omitido!=null){C.omitidos.push({...x,paquete:f.name});continue}x.paquete=f.name;
      const dup=C.lista.find(y=>y.tipo===x.tipo&&y.serie===x.serie&&y.numero===x.numero&&(libro==="ventas"||y.emisorRuc===x.emisorRuc));
      if(dup){if(rangoFuente(x.fuente)>rangoFuente(dup.fuente))Object.assign(dup,{...x,id:dup.id});else C.omitidos.push({archivo:x.archivo,omitido:`repetido: ${x.serie}-${x.numero} ya está cargado (${dup.archivo})`});continue}
      C.lista.push(x)}}
    catch(err){C.omitidos.push({archivo:f.name,omitido:"no se pudo leer: "+(err.message||err)})}
    CON.leyendo.hechos++;renderConcar();
  }
  CON.leyendo=null;
  completarNombres(C,libro);
  for(const d of C.lista)revisarDoc(d,libro,ruc);
  const per=modaPeriodo(C.lista);if(per)C.periodo=per;
  aviso(`${C.lista.length} comprobante(s) listos${C.omitidos.length?` · ${C.omitidos.length} archivo(s) sin leer`:""}${C.mapear?" · falta asignar columnas del registro":""}`);
  renderConcar();
}
const rangoFuente=f=>({xml:5,sire:4,registro:4,qr:3,pdf:2,ocr:1})[f]||0;
function modaPeriodo(lista){const c={};for(const d of lista){const p=mesDe(d.fecha);if(p)c[p]=(c[p]||0)+1}return Object.entries(c).sort((a,b)=>b[1]-a[1])[0]?.[0]||""}
/* nombre del proveedor o cliente que falta (OCR): desde los registros cargados y las consultas guardadas */
function completarNombres(C,libro){
  const nom={};
  for(const f of (RC.excel?RC.excel.filas:[]))if(f.doc&&f.nombre)nom[String(f.doc).replace(/\D/g,"")]=f.nombre;
  for(const f of VAL.libros.ventas||[])if(f.doc&&f.nombre)nom[f.doc]=f.nombre;
  for(const d of C.lista){const k=libro==="compras"?d.emisorRuc:d.receptorDoc;if(k&&(d.emisorNombre||d.receptorNombre))nom[k]=nom[k]||(libro==="compras"?d.emisorNombre:d.receptorNombre)}
  for(const d of C.lista){if(libro==="compras"&&(!d.emisorNombre||d.confianza!=="exacto")&&nom[d.emisorRuc])d.emisorNombre=nom[d.emisorRuc];if(libro==="ventas"&&!d.receptorNombre&&nom[d.receptorDoc])d.receptorNombre=nom[d.receptorDoc]}
}
async function aplicarMapeo(libro){
  const C=CON.docs[libro];const M=C&&C.mapear;if(!M)return;
  const mapa={};qa("#cpeMapeo [data-map]").forEach(s=>{mapa[s.dataset.map]=s.value});
  const faltan=REG_CAMPOS.filter(([k,,req])=>req&&!mapa[k]&&!(k==="serie"&&mapa.numero)&&!(k==="numero"&&mapa.serie));if(faltan.length){aviso(`Falta elegir: ${faltan.map(f=>f[1]).join(", ")}`);return}
  if(DB.v9sql&&q("#cpeMapeoGuardar").checked){const {error}=await sb.from("formatos_registro").upsert([{ruc_empresa:C.ruc,firma:M.firma,nombre:M.hoja,mapa}],{onConflict:"ruc_empresa,firma"});if(!error)(FMT_REG.porRuc[C.ruc]=FMT_REG.porRuc[C.ruc]||{})[M.firma]={nombre:M.hoja,mapa};else aviso(mensajeError(error))}
  const docs=leerRegistroDocs(M.wb,M.archivo||M.hoja,libro,{...mapa,_hoja:M.hoja,_fila:M.fila}).filter(x=>!x.omitido&&!x.mapear);for(const d of docs)d.paquete=M.paquete||M.archivo||M.hoja;C.mapear=null;C.lista.push(...docs);completarNombres(C,libro);for(const d of C.lista)revisarDoc(d,libro,C.ruc);
  const per=modaPeriodo(C.lista);if(per)C.periodo=per;aviso(`${docs.length} comprobante(s) leídos del registro`);renderConcar();
}

/* ---------- 7. Comprobantes para los asientos: archivos cargados o validación de ventas/compras ---------- */
const tdocIdent=d=>{const x=String(d||"").replace(/\D/g,"");return x.length===11?"6":x.length===8?"1":"0"};
function docsDe(libro){
  const C=CON.docs[libro];
  if(C&&C.lista.length&&CON.origen[libro]!=="validacion")return {fuente:"archivos",ruc:C.ruc,periodo:C.periodo||CTX.periodo,filas:C.lista.filter(d=>!d.anulado).map(d=>{
    const v=libro==="ventas";return {clave:d.id,tipo:d.tipo,serie:d.serie,numero:d.numero,fecha:d.fecha,fvenc:d.fvenc,docTipo:v?(d.receptorTipoDoc||tdocIdent(d.receptorDoc)):"6",doc:v?d.receptorDoc:d.emisorRuc,
      nombre:v?d.receptorNombre:d.emisorNombre,moneda:d.moneda,tc:d.tc,base:d.base,igv:d.igv,nograv:r2c(d.exonerado+d.inafecto+d.isc+d.otros),icbper:d.icbper,total:d.total,desc:d.desc,ref:d.ref,detr:d.detr}})};
  /* desde Validación de Ventas o de Compras (importes del registro en soles) */
  const conv=(f,clave,v)=>{const tc=+f.tc>1.2?+f.tc:0,div=x=>tc?r2c(x/tc):r2c(x),total=Math.abs(+f.total||0),igv=Math.min(Math.abs(+f.igv||0),total);
    return {clave,tipo:rcTipo(f.tipo),serie:rcSerie(f.serie),numero:f.numeroOrig||f.numero,fecha:f.fecha,fvenc:f.fvenc&&/^\d{2}\/\d{2}\/\d{4}$/.test(f.fvenc)?f.fvenc:"",docTipo:f.docTipo||tdocIdent(f.doc),doc:String(f.doc||"").replace(/\.0+$/,"").trim(),nombre:f.nombre||"",
      moneda:tc?"USD":"PEN",tc,base:igv?div(total-igv):0,igv:div(igv),nograv:igv?0:div(total),icbper:0,total:div(total),desc:"",ref:f.fref||f.nref?{tipo:"01",serie:String(f.nref||"").split("-")[0],numero:String(f.nref||"").split("-").pop(),fecha:f.fref||""}:null,detr:null}};
  /* si ya empezaste a subir comprobantes de otra empresa, no mezclo con la validación de otra */
  const rv=libro==="ventas"?VAL.ruc:rcEmpresaRuc();
  if(C&&C.ruc&&rv&&C.ruc!==rv)return {fuente:"archivos",ruc:C.ruc,periodo:C.periodo||CTX.periodo,filas:[]};
  if(libro==="ventas")return {fuente:"validacion",ruc:VAL.ruc,periodo:VAL.periodo,filas:(VAL.libros.ventas||[]).map(f=>conv(f,`${f.fila}`,true))};
  return {fuente:"validacion",ruc:rcEmpresaRuc(),periodo:rcPeriodo(),filas:(RC.excel?RC.excel.filas:[]).map(f=>conv(f,`${f.fila}`,false))};
}
function concarEmpresa(){
  const t=CON.tab;
  if(t==="ventas"||t==="compras"){const D=docsDe(t);return {ruc:D.ruc||CTX.ruc,periodo:D.periodo||CTX.periodo}}
  if(t==="planilla"){const a=ENGINE&&ENGINE.asientoPlanilla&&ENGINE.asientoPlanilla();return a?{ruc:a.ruc,periodo:a.periodo}:{ruc:CTX.ruc,periodo:CTX.periodo}}
  return {ruc:CTX.ruc,periodo:CTX.periodo};
}
const necesitaCCLinea=(ruc,cuenta,cc)=>{const x=cuentaPlan(ruc,cuenta);return x?x.pide_cc:/^[69]/.test(cuenta)&&!!cc};
function asientosVentas(ruc,periodo,usadas,avisos){
  const D=docsDe("ventas");if(D.ruc!==ruc)return [];
  const sub=cta(ruc,"general","sub_ventas",usadas);const out=[];let n=CON.num;
  for(const f of D.filas){
    if(!f.total){avisos.push(`${f.serie}-${f.numero}: importe 0 (¿anulado?), no genera asiento`);continue}
    const nc=f.tipo==="07",DH=nc?"H":"D",HD=nc?"D":"H",us=f.moneda==="USD";
    const g=cuentaDe(ruc,"ventas",f,usadas),cuenta=resolverCuenta(ruc,g.cuenta);
    const fechaA=mesDe(f.fecha)===periodo?f.fecha:ultimoDia(periodo),num=periodo.slice(4)+String(n++).padStart(4,"0");
    const comun={sub,num,fecha:fechaA,moneda:us?"US":"MN",tc:us&&f.tc?f.tc:"",tconv:us&&f.tc?"C":"V",glosa:`VENTA ${f.serie}-${f.numero} ${f.nombre||""}`.slice(0,40),tdoc:cta(ruc,"general","tdoc:"+f.tipo,usadas)||"OT",ndoc:`${f.serie}-${String(f.numero).padStart(8,"0")}`,fdoc:f.fecha,fven:f.fvenc||f.fecha,glosad:(f.nombre||"").slice(0,30)};
    const ref=nc&&f.ref?{tref:cta(ruc,"general","tdoc:"+(f.ref.tipo||"01"),usadas)||"FT",nref:`${f.ref.serie}-${String(f.ref.numero).padStart(8,"0")}`,fref:f.ref.fecha||""}:{};
    const ing=r2c(f.total-f.igv-f.icbper);
    out.push({clave:`V|${f.clave}`,docClave:f.clave,doc:`${f.tipo} ${f.serie}-${f.numero}`,nombre:f.nombre,ruc:f.doc,gasto:g,lineas:[
      lineaC({...comun,...ref,cuenta:resolverCuenta(ruc,cta(ruc,"ventas","cliente",usadas)),anexo:f.doc||"",dh:DH,imp:f.total}),
      ...(f.igv?[lineaC({...comun,...ref,cuenta:resolverCuenta(ruc,cta(ruc,"ventas","igv",usadas)),dh:HD,imp:f.igv})]:[]),
      ...(f.icbper?[lineaC({...comun,...ref,cuenta:resolverCuenta(ruc,cta(ruc,"ventas","icbper",usadas)),dh:HD,imp:f.icbper})]:[]),
      lineaC({...comun,...ref,cuenta,cc:necesitaCCLinea(ruc,cuenta,g.cc)?g.cc:"",dh:HD,imp:ing,tasaigv:f.igv?(Math.abs(f.igv-f.base*0.1)<0.02*Math.max(1,f.base)?10:18):0})]});
  }
  return out;
}
function asientosCompras(ruc,periodo,usadas,avisos){
  const D=docsDe("compras");if(D.ruc!==ruc)return [];
  const sub=cta(ruc,"general","sub_compras",usadas);const out=[];let n=CON.num;
  for(const f of D.filas){
    if(!f.total){avisos.push(`${f.serie}-${f.numero}: importe 0, no genera asiento`);continue}
    if(!f.serie||!f.numero){avisos.push(`${f.clave}: sin serie o número, no genera asiento`);continue}
    const tipo=rcTipo(f.tipo),nc=tipo==="07",DH=nc?"H":"D",HD=nc?"D":"H",us=f.moneda==="USD";
    const g=cuentaDe(ruc,"compras",f,usadas),cuenta=resolverCuenta(ruc,g.cuenta);
    const fechaA=mesDe(f.fecha)===periodo?f.fecha:ultimoDia(periodo),num=periodo.slice(4)+String(n++).padStart(4,"0");
    const comun={sub,num,fecha:fechaA,moneda:us?"US":"MN",tc:us&&f.tc?f.tc:"",tconv:us&&f.tc?"C":"V",glosa:`COMPRA ${f.serie}-${f.numero} ${f.nombre||""}`.slice(0,40),tdoc:cta(ruc,"general","tdoc:"+tipo,usadas)||"OT",ndoc:`${f.serie}-${String(f.numero).padStart(8,"0")}`,fdoc:f.fecha,fven:f.fvenc||f.fecha,glosad:(f.nombre||"").slice(0,30)};
    const ref=nc&&f.ref?{tref:cta(ruc,"general","tdoc:"+(f.ref.tipo||"01"),usadas)||"FT",nref:`${f.ref.serie}-${String(f.ref.numero).padStart(8,"0")}`,fref:f.ref.fecha||""}:{};
    out.push({clave:`C|${f.clave}`,docClave:f.clave,doc:`${tipo} ${f.serie}-${f.numero}`,nombre:f.nombre,ruc:f.doc,gasto:g,lineas:[
      lineaC({...comun,...ref,cuenta,cc:necesitaCCLinea(ruc,cuenta,g.cc)?g.cc:"",dh:DH,imp:r2c(f.total-f.igv),tasaigv:f.igv?18:0}),
      ...(f.igv?[lineaC({...comun,...ref,cuenta:resolverCuenta(ruc,cta(ruc,"compras","igv",usadas)),dh:DH,imp:f.igv})]:[]),
      lineaC({...comun,...ref,cuenta:resolverCuenta(ruc,tipo==="02"?cta(ruc,"compras","honorarios",usadas):cta(ruc,"compras","proveedor",usadas)),anexo:f.doc,dh:HD,imp:f.total})]});
  }
  if(D.filas.some(f=>rcTipo(f.tipo)==="02"))avisos.push("Recibos por honorarios: el asiento va por el total; si hubo retención de 4ta, regístrala en CONCAR.");
  return out;
}
function asientosPlanilla(ruc,periodo,usadas,avisos,errores){return asientosPlanillaV92(ruc,periodo,usadas,avisos,errores||[])}
/* revisión con el plan de cuentas de la empresa (si está cargado) */
function revisarAsientos(asientos,ruc){
  const errores=[],avisos=[];const P=planDe(ruc);
  for(const a of asientos){
    const d=r2c(a.lineas.filter(l=>l.dh==="D").reduce((s,l)=>s+l.imp,0)),h=r2c(a.lineas.filter(l=>l.dh==="H").reduce((s,l)=>s+l.imp,0));
    a.debe=d;a.haber=h;a.cuadra=Math.abs(d-h)<0.005;
    if(!a.cuadra)errores.push(`${a.doc}: no cuadra (debe ${money(d)} · haber ${money(h)})`);
    for(const l of a.lineas){
      const c=String(l.cuenta||"");
      if(!/^\d{2,12}$/.test(c)){errores.push(`${a.doc}: cuenta «${c||"vacía"}» no válida`);continue}
      if(l.imp<0)errores.push(`${a.doc}: importe negativo en ${c}`);
      if(P){const x=P.m.get(c);
        if(!x)errores.push(`La cuenta ${c} no existe en el plan de cuentas de la empresa`);
        else if(!x.analitica)errores.push(`La cuenta ${c} (${x.nombre}) es de título: elige una cuenta de movimiento`);
        else{if(x.pide_cc&&!l.cc)errores.push(`La cuenta ${c} (${x.nombre}) pide centro de costo`);if(x.anexo&&!l.anexo)avisos.push(`${a.doc}: la cuenta ${c} pide código de anexo`)}}
      else if(ANEXO_RE.test(c)&&!l.anexo)avisos.push(`${a.doc}: la cuenta ${c} suele pedir código de anexo`);
    }
  }
  return {errores:[...new Set(errores)],avisos:[...new Set(avisos)]};
}
function generarConcar(){
  const {ruc,periodo}=concarEmpresa();CON.ruc=ruc;CON.periodo=periodo;
  const usadas=new Set(),avisos=[],errs=[];let asientos=[];
  if(/^\d{11}$/.test(ruc)&&/^\d{6}$/.test(periodo)){
    if(CON.tab==="ventas")asientos=asientosVentas(ruc,periodo,usadas,avisos);
    else if(CON.tab==="compras")asientos=asientosCompras(ruc,periodo,usadas,avisos);
    else if(CON.tab==="planilla")asientos=asientosPlanilla(ruc,periodo,usadas,avisos,errs);
    else if(CON.tab==="bancos")asientos=asientosBancos(ruc,periodo,usadas,avisos);
  }
  for(const a of asientos)for(const l of a.lineas)l.cuenta=resolverCuenta(ruc,l.cuenta);
  const rev=revisarAsientos(asientos,ruc);
  const negativos=errs.filter(e=>typeof e==="object");
  CON.res={ruc,periodo,asientos,usadas:[...usadas],avisos:[...new Set([...avisos,...rev.avisos])],errores:[...new Set([...errs.filter(e=>typeof e==="string"),...rev.errores])],negativos};
  if(CON.tab==="compras"&&formatoCompras(ruc)==="masivo")CON.res.masivo=filasMasivoCompras(ruc,periodo,usadas);
  return CON.res;
}

/* ---------- 8. Carga masiva de compras de CONCAR (una fila por comprobante) ---------- */
const MASIVO_COLS=[["sub","SubDiario","Ver T.G. 02","2 Caracteres"],["num","Comprobante","Los dos primeros dígitos son el mes y los otros 4 siguientes un correlativo (MM0001)","6 Caracteres"],["fecha","Fecha de comprobante","Solo Fecha","dd/mm/aaaa"],["fdoc","Fecha de documento","Solo Fecha","dd/mm/aaaa"],
  ["fven","Fecha de vencimiento o fecha de pago","Solo Fecha","dd/mm/aaaa"],["tdoc","Tipo de Documento","Ver T.G.06 y T.G.53","2 Caracteres"],["ndoc","Número de Documento","Serie-Número","20 Caracteres"],["tident","Tipo de documento de identidad","Sólo 0, 1, 4, 6, 7 y A","1 Caracter"],
  ["ident","Número de documento de identidad","Ingresar solo anexos.","20 Caracteres"],["nombre","Apellidos y Nombres, denominación o razón social del proveedor","Glosa","40 Caracteres"],["moneda","Moneda","Sólo 'MN' Y 'US'","2 Caracteres"],
  ["base","Base imponible","Sólo números","2 decimales"],["igv","IGV","Sólo números","2 decimales"],["icbper","ICBPER","Sólo números","2 decimales"],["nograv","Valor de las adquisiciones no gravadas","Sólo números","2 decimales"],["isc","ISC","Sólo números","2 decimales"],
  ["otros","Otros tributos y cargos","Sólo números","2 decimales"],["total","Importe total","Sólo números","2 decimales"],["dconst","Número de constancia de depósito de detracción","","12 caracteres"],["dfecha","Fecha de emisión de constancia de depósito de detracción","Solo Fecha","dd/mm/aaaa"],
  ["dimp","Importe detracción","Sólo números","2 decimales"],["dcod","Código detracción","","5 Caracteres"],["tconv","Tipo de Conversión","Solo: 'C'= Especial, 'M'=Compra, 'V'=Venta","1 Caracter"],["tc","Tipo de cambio","Sólo números. Llenar solo si el tipo de cambio es 'C'","3 decimales"],
  ["fref","Referencia del comprobante de pago que se modifica Fecha","Fecha documento. Llenar solo cuando el tipo de documento es nota de crédito o débito.","dd/mm/aaaa"],["tref","Referencia del comprobante de pago que se modifica Tipo","Tipo de documento. Llenar solo cuando el tipo de documento es nota de crédito o débito.","2 caracteres"],
  ["sref","Referencia del comprobante de pago que se modifica Serie","Serie de documento. Llenar solo cuando el tipo de documento es nota de crédito o débito.","10 caracteres"],["nref","Referencia del comprobante de pago que se modifica Numero","Número de documento. Llenar solo cuando el tipo de documento es nota de crédito o débito.","20 caracteres"],
  ["ctapagar","Número de cuenta contable por pagar","T.G. 53 Mantenimiento en parámetros de compras.","8 caracteres"],["ctagasto","Número de cuenta contable de costo o gasto","Ingresar una cuenta de gasto o costo del plan de cuentas y que no sea título.","8 caracteres"],
  ["cc","Centro de costo","Si Cuenta Contable tiene habilitado C. Costo, Ver T.G. 05","6 caracteres"],["anexoref","Anexo de referencia","Ingresar solo anexos.","20 caracteres"],["tasa","Tasa IGV","Obligatorio para comprobantes de compras, valores validos 0,10,18.","Numérico"]];
const formatoCompras=ruc=>ctaConf(ruc,"general","formato_compras")||"masivo";
const llenarCuentasMasivo=ruc=>ctaConf(ruc,"general","masivo_cuentas")!=="N";
function filasMasivoCompras(ruc,periodo,usadas){
  const D=docsDe("compras");if(D.ruc!==ruc)return {filas:[],errores:[]};
  const sub=cta(ruc,"general","sub_compras",usadas),llenar=llenarCuentasMasivo(ruc),filas=[],errores=[];let n=CON.num;
  const ini=`01/${periodo.slice(4)}/${periodo.slice(0,4)}`;
  for(const f of D.filas){
    const tipo=rcTipo(f.tipo),us=f.moneda==="USD";
    const p=[];if(!f.serie||!f.numero)p.push("sin serie o número");if(!f.fecha)p.push("sin fecha");if(!f.total)p.push("sin importe");
    if(Math.abs(r2c(f.base+f.igv+f.nograv+f.icbper)-f.total)>0.05)p.push(`base + IGV + no gravado (${money(f.base+f.igv+f.nograv+f.icbper)}) no suma el total (${money(f.total)})`);
    if(p.length)errores.push(`${tipo} ${f.serie}-${f.numero}: ${p.join(", ")}`);
    const g=cuentaDe(ruc,"compras",f,usadas),gasto=resolverCuenta(ruc,g.cuenta),pagar=resolverCuenta(ruc,tipo==="02"?cta(ruc,"compras","honorarios",usadas):cta(ruc,"compras","proveedor",usadas));
    filas.push({clave:f.clave,sub,num:periodo.slice(4)+String(n++).padStart(4,"0"),fecha:mesDe(f.fecha)===periodo?f.fecha:ini,fdoc:f.fecha,fven:f.fvenc||"",tdoc:cta(ruc,"general","tdoc:"+tipo,usadas)||"OT",
      ndoc:`${f.serie}-${String(f.numero).padStart(8,"0")}`,tident:f.docTipo||"6",ident:f.doc,nombre:(f.nombre||"").slice(0,40),moneda:us?"US":"MN",base:f.base,igv:f.igv,icbper:f.icbper||"",nograv:f.nograv||"",isc:"",otros:"",total:f.total,
      dconst:"",dfecha:"",dimp:f.detr&&f.detr.monto?f.detr.monto:"",dcod:f.detr&&f.detr.cod?f.detr.cod:"",tconv:us&&f.tc?"C":"V",tc:us&&f.tc?f.tc:"",
      fref:f.ref?f.ref.fecha||"":"",tref:f.ref?(cta(ruc,"general","tdoc:"+(f.ref.tipo||"01"),usadas)||"FT"):"",sref:f.ref?f.ref.serie:"",nref:f.ref?String(f.ref.numero).padStart(8,"0"):"",
      ctapagar:llenar?pagar:"",ctagasto:llenar?gasto:"",cc:llenar&&necesitaCCLinea(ruc,gasto,g.cc)?g.cc:"",anexoref:"",tasa:f.igv?(Math.abs(f.igv-f.base*0.10)<Math.max(0.05,f.base*0.002)?10:18):0,origen:g.origen});
    if(llenar){const x=cuentaPlan(ruc,gasto);if(x&&x.pide_cc&&!g.cc)errores.push(`${f.serie}-${f.numero}: la cuenta ${gasto} pide centro de costo`);if(planDe(ruc)&&!x)errores.push(`La cuenta ${gasto} no existe en el plan de cuentas de la empresa`)}
  }
  return {filas,errores:[...new Set(errores)]};
}
function excelMasivoCompras(){
  const R=CON.res;const M=R&&R.masivo;if(!M||!M.filas.length){aviso("No hay comprobantes para descargar");return}
  if(M.errores.length){aviso(`Corrige primero ${M.errores.length} error(es): ${M.errores[0]}`);return}
  const aoa=[["COMPRAS",...MASIVO_COLS.map(c=>c[1])],["Restricciones",...MASIVO_COLS.map(c=>c[2])],["Tamaño/Formato",...MASIVO_COLS.map(c=>c[3])]];
  const fechas=new Set(["fecha","fdoc","fven","dfecha","fref"]),nums=new Set(["base","igv","icbper","nograv","isc","otros","total","dimp","tc","tasa"]);
  for(const f of M.filas)aoa.push([null,...MASIVO_COLS.map(([k])=>{let v=f[k];if(v==null||v==="")return null;
    if(fechas.has(k)){const iso=isoDe(v);return iso?{t:"n",v:(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))-Date.UTC(1899,11,30))/864e5,z:"dd/mm/yyyy"}:v}
    if(nums.has(k))return +v;if(k==="sub"||k==="tident")return /^\d+$/.test(String(v))?+v:String(v);if(k==="ident")return /^\d{8,11}$/.test(String(v))?+v:String(v);return String(v)})]);
  const ws=XLSX.utils.aoa_to_sheet(aoa);ws["!cols"]=[{wch:14},...MASIVO_COLS.map(c=>({wch:Math.min(30,Math.max(9,c[1].length*0.6))}))];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"CargaComprasMasivo");
  const e=DB.empresas.find(x=>x.ruc===R.ruc);
  descargar(new Blob([XLSX.write(wb,{type:"array",bookType:"xlsx"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),`CONCAR_COMPRAS_MASIVO_${nombreArchivo(e?e.nombre:R.ruc)}_${R.periodo}.xlsx`);
}
function excelConcarV92(){
  if(CON.tab==="compras"&&CON.res&&CON.res.masivo){excelMasivoCompras();return}
  const R=CON.res;if(R&&R.negativos&&R.negativos.length){aviso(`Revisa primero ${R.negativos.length} trabajador(es) con provisiones negativas (o márcalos como revisados)`);return}
  if(CON.tab==="planilla"&&R&&R.asientos.length){excelConcar(CON.plSub==="bbss"?"BBSS":"PLANILLA");return}
  excelConcar();
}

/* ---------- 9. Validar con SUNAT los comprobantes cargados ---------- */
async function validarDocsSunat(libro){
  const C=CON.docs[libro];if(!C||!C.lista.length||CON.validandoDocs)return;
  const lista=C.lista.filter(d=>!d.anulado&&d.serie&&d.numero&&d.fecha&&d.total&&/^(01|03|04|07|08|02)$/.test(d.tipo));
  if(!lista.length){aviso("No hay comprobantes que SUNAT pueda validar (facturas, boletas, notas o recibos con serie, número, fecha e importe).");return}
  CON.validandoDocs=true;renderConcar();let hechos=0;
  try{
    for(let i=0;i<lista.length;i+=LOTE_SUNAT){
      const lote=lista.slice(i,i+LOTE_SUNAT);
      const req=lote.map(d=>{const emi=libro==="compras"?d.emisorRuc:C.ruc,cod=d.tipo==="02"?"R1":d.tipo;const x={id:d.id,numRuc:emi,codComp:cod,numeroSerie:d.serie.slice(0,4),numero:String(+d.numero||d.numero),fechaEmision:d.fecha};if(/^[A-Z]/.test(d.serie))x.monto=d.total.toFixed(2);return x});
      const r=await llamarSunat({comprobantes:req});
      for(const x of r.resultados||[]){const d=lote.find(z=>z.id===x.id);if(d){d.sunat={...clasificar(x),estadoCp:x.estadoCp??null,estadoRuc:x.estadoRuc??null,condDomiRuc:x.condDomiRuc??null}}}
      hechos+=lote.length;CON.progresoDocs=`${hechos} de ${lista.length}`;renderConcar();
    }
    const mal=lista.filter(d=>d.sunat&&d.sunat.resultado!=="valido").length;
    aviso(`Validación con SUNAT: ${lista.length-mal} válido(s)${mal?`, ${mal} con observaciones (revisa los datos leídos)`:""}.`);
  }catch(err){aviso(err.message)}
  finally{CON.validandoDocs=false;CON.progresoDocs="";renderConcar()}
}

/* ---------- 10. Pantalla de Asientos CONCAR ---------- */
const FUENTE_TXT={xml:["ok","XML"],qr:["ok","QR"],sire:["ok","SIRE"],registro:["ok","Registro"],pdf:["info","PDF"],ocr:["warn","Foto (revisar)"]};
function renderConcar(){
  if(!DB.user||!q("#sec-concar"))return;
  qa("#concarTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ctab===CON.tab)));
  q("#concarV7").hidden=DB.v7;q("#concarV9").hidden=DB.v9sql!==false;
  const t=CON.tab,vistas={cuentas:"#concarVistaCuentas",plantilla:"#concarVistaPlantilla",plan:"#concarVistaPlan",reglas:"#concarVistaReglas",cc:"#concarVistaCC"};
  const esAsientos=!vistas[t];q("#concarVistaAsientos").hidden=!esAsientos;for(const [k,s] of Object.entries(vistas))q(s).hidden=t!==k;
  const {ruc,periodo}=concarEmpresa();const e=DB.empresas.find(x=>x.ruc===ruc);
  if(DB.v9sql&&/^\d{11}$/.test(ruc)&&!PLAN.porRuc[ruc]&&!PLAN.cargando[ruc])asegurarPlan(ruc).then(c=>{if(c)renderConcar()});
  q("#concarTitulo").innerHTML=e?`${marca(e)} ${escH(e.nombre)}`:"Asientos para CONCAR";
  q("#concarSub").textContent=e?`RUC ${ruc} · ${perLabel(periodo)} · ${CON_TABS[t]}`:"Genera el Excel para importar los asientos en CONCAR (Carga de comprobantes desde Excel)";
  q("#concarCtas").innerHTML=listaCuentasDatalist(ruc);
  if(t==="cuentas"){renderCuentasCfg(ruc);return}
  if(t==="plantilla"){renderPlantillaCfg(ruc);return}
  if(t==="plan"){renderPlanCfg(ruc);return}
  if(t==="reglas"){renderReglasCfg(ruc);return}
  if(t==="cc"){renderCCCfg(ruc);return}
  /* origen de los datos */
  const org=q("#concarOrigen");q("#concarBancoCarga").hidden=t!=="bancos";
  q("#concarCpe").hidden=!(t==="ventas"||t==="compras");q("#concarPlanilla").hidden=t!=="planilla";q("#concarFormatoBox").hidden=t!=="compras";
  if(t==="ventas"||t==="compras"){const D=docsDe(t);const C=CON.docs[t];
    org.innerHTML=D.fuente==="archivos"?`<b>${D.filas.length}</b> comprobante(s) cargados desde archivos para <b>${escH(e?e.nombre:ruc)}</b> · ${perLabel(periodo)}.`
      :D.filas.length?`<b>${D.filas.length}</b> ${t==="ventas"?"venta(s)":"compra(s)"} de <b>${escH(e?e.nombre:D.ruc)}</b> · ${perLabel(D.periodo)} · desde «${t==="ventas"?"Validación de Ventas":"Validación de Compras"}». También puedes subir los comprobantes (PDF, XML, fotos, ZIP), la propuesta del SIRE o el registro de la facturadora.`
      :`Sube los comprobantes (PDF, XML, fotos o un ZIP), la propuesta del SIRE o el registro de la facturadora, o carga el registro en <button class="linkbtn" data-go="${t==="ventas"?"sunat":"compras"}">${t==="ventas"?"Validación de Ventas":"Validación de Compras"}</button>.`;
    renderCpePanel(t);
    if(t==="compras"){q("#concarFormato").value=formatoCompras(ruc);q("#concarMasivoCtas").checked=llenarCuentasMasivo(ruc);q("#concarMasivoCtasBox").hidden=formatoCompras(ruc)!=="masivo"}}
  else if(t==="planilla"){const a=planillaDatos();org.innerHTML=a?`Planilla de <b>${escH(e?e.nombre:a.ruc)}</b> · ${perLabel(a.periodo)} · ${a.trabajadores.length} trabajador(es) · desde «Liquidación y PLAME».`:`Carga la liquidación en <button class="linkbtn" data-go="exportar">Exportar PLAME</button>.`;renderPlanillaPanel(ruc,a)}
  else org.innerHTML=CON.bancos?`Extracto <b>${escH(CON.bancos.archivo)}</b> · ${CON.bancos.movs.length} movimiento(s). Se emparejan con las ventas y compras cargadas${CON.pendientes.length?` y ${CON.pendientes.length} comprobante(s) pendientes`:""}.`:"Sube el extracto del banco (Excel o CSV) de la empresa de la barra de arriba.";
  q("#concarNum").value=t==="planilla"&&CON.plSub==="bbss"?CON.numBbss:CON.num;
  q("#concarNumEtq").firstChild.textContent=t==="planilla"?(CON.plSub==="bbss"?"Número de comprobante (beneficios sociales)":"Número de comprobante (planilla)"):"Primer número de comprobante";
  const R=generarConcar();const M=R.masivo;
  const lineas=R.asientos.reduce((s,a)=>s+a.lineas.length,0),debe=r2c(R.asientos.reduce((s,a)=>s+a.debe,0)),haber=r2c(R.asientos.reduce((s,a)=>s+a.haber,0));
  const errores=M?M.errores:R.errores;
  const kpi=(tt,v,s,cl)=>`<div><div class="eyebrow">${tt}</div><div class="v"${cl?` style="color:var(--${cl})"`:""}>${v}</div><div class="s">${s}</div></div>`;
  q("#concarKpis").innerHTML=M?kpi("Comprobantes",M.filas.length,"una fila por comprobante")+kpi("Importe total",money(M.filas.reduce((s,f)=>s+(+f.total||0),0)),"en la moneda de cada comprobante")+kpi("IGV",money(M.filas.reduce((s,f)=>s+(+f.igv||0),0)),"crédito fiscal")+kpi("Errores",errores.length,errores.length?"corrígelos antes de descargar":"listo para CONCAR",errores.length?"bad":"ok")+kpi("Cuentas sugeridas",R.usadas.length,R.usadas.length?"no configuradas: revísalas":"todas configuradas",R.usadas.length?"warn":"")
    :kpi("Asientos",R.asientos.length,`${lineas} línea(s)`)+kpi("Debe",money(debe),"en la moneda de cada comprobante")+kpi("Haber",money(haber),R.asientos.every(a=>a.cuadra)?"todos cuadran":"hay asientos que no cuadran",R.asientos.every(a=>a.cuadra)?"ok":"bad")
    +kpi("Errores",errores.length+R.negativos.length,errores.length+R.negativos.length?"corrígelos antes de descargar":"listo para CONCAR",errores.length+R.negativos.length?"bad":"ok")+kpi("Cuentas sugeridas",R.usadas.length,R.usadas.length?"no configuradas: revísalas":"todas configuradas",R.usadas.length?"warn":"");
  const al=[];
  if(errores.length)al.push(`<article class="alerta alerta-bad"><div class="alerta-head"><span class="chip bad">${errores.length}</span><b>Errores: no se puede descargar</b></div><p>${errores.slice(0,10).map(escH).join("<br>")}${errores.length>10?"<br>…":""}</p></article>`);
  if(R.negativos.length)al.push(`<article class="alerta alerta-bad"><div class="alerta-head"><span class="chip bad">${R.negativos.length}</span><b>Provisiones negativas: revisa antes de descargar</b></div>${R.negativos.map(n=>`<p>${escH(n.txt)}</p><label class="check"><input type="checkbox" data-revisado="${escH(n.doc)}"><span>Revisado: es correcto, generar igual</span></label>`).join("")}</article>`);
  if(R.usadas.length)al.push(`<article class="alerta alerta-warn"><div class="alerta-head"><span class="chip warn">${R.usadas.length}</span><b>Cuentas sugeridas (no configuradas)</b><button type="button" class="linkbtn" data-ctab="cuentas">Configurar</button></div><p>Se usan cuentas del PCGE como sugerencia${planDe(ruc)?" (adaptadas a tu plan de cuentas)":""}: ${R.usadas.map(k=>`<span class="mono">${escH(k.split("|")[1])}</span>`).join(", ")}. Revísalas en «Cuentas de la empresa».</p></article>`);
  if(!planDe(ruc)&&DB.v9sql&&/^\d{11}$/.test(ruc))al.push(`<article class="alerta alerta-info"><div class="alerta-head"><b>Sin plan de cuentas</b><button type="button" class="linkbtn" data-ctab="plan">Importar plan</button></div><p>Importa el plan de cuentas de CONCAR de esta empresa: la página usará tus cuentas de movimiento, avisará si una cuenta no existe o es de título y sabrá qué cuentas piden centro de costo o anexo.</p></article>`);
  if(R.avisos.length)al.push(`<article class="alerta alerta-info"><div class="alerta-head"><span class="chip info">${R.avisos.length}</span><b>Para revisar</b></div><p>${R.avisos.slice(0,8).map(escH).join("<br>")}${R.avisos.length>8?"<br>…":""}</p></article>`);
  const box=q("#concarAlertas");box.hidden=!al.length;box.innerHTML=al.length?`<div class="alertas-lista">${al.join("")}</div>`:"";
  q("#concarDescargar").disabled=M?(!M.filas.length||!!errores.length):(!R.asientos.length||!!errores.length||!!R.negativos.length);
  q("#concarDescargar").textContent=M?"Descargar carga masiva de compras":t==="planilla"?(CON.plSub==="bbss"?"Descargar Excel de beneficios sociales":"Descargar Excel de planilla"):"Descargar Excel para CONCAR";
  q("#concarPlantillaNota").textContent=M?"Formato «Carga masiva de compras» de CONCAR (una fila por comprobante, desde la fila 4).":plantillaConcar(R.ruc)?"Con la plantilla de CONCAR que subiste.":"Con el formato estándar de CONCAR (columnas desde la B, asientos desde la fila 4). Si tu CONCAR usa otro, sube tu plantilla.";
  /* tabla */
  q("#concarTablaTit").textContent=M?"Carga masiva de compras":"Asientos";
  const tb=q("#concarTabla");const filas=[];let k=0;
  if(M){q("#concarCab").innerHTML=`<tr><th>N°</th><th>Fecha</th><th>Documento</th><th>Proveedor</th><th class="num">Base</th><th class="num">IGV</th><th class="num">No grav.</th><th class="num">Total</th><th>Cta. pagar</th><th>Cta. gasto</th><th>C. costo</th><th>Tasa</th></tr>`;
    for(const f of M.filas){if(k++>=400)break;filas.push(`<tr><td class="mono">${escH(f.num)}</td><td class="mono">${escH(f.fecha)}</td><td class="mono">${escH(f.tdoc)} ${escH(f.ndoc)}</td><td class="wrap">${escH(f.nombre)}<div class="note mono">${escH(f.ident)}</div></td><td class="num mono">${money(f.base)}</td><td class="num mono">${money(f.igv)}</td><td class="num mono">${f.nograv?money(f.nograv):""}</td><td class="num mono">${money(f.total)}${f.moneda==="US"?' <span class="note">US$</span>':""}</td><td class="mono">${escH(f.ctapagar)}</td><td class="mono"><input class="c-cta" data-cgasto="C|${escH(f.clave)}" data-ruc="${escH(f.ident||"")}" value="${escH(f.ctagasto)}" list="concarCtas" size="8" title="${escH(f.origen)}"></td><td class="mono">${escH(f.cc)}</td><td class="mono">${f.tasa}</td></tr>`)}}
  else{q("#concarCab").innerHTML=`<tr><th>Sub-N°</th><th>Fecha</th><th>Cuenta</th><th>Anexo</th><th>C. costo</th><th>D/H</th><th class="num">Importe</th><th>Documento</th><th>Glosa</th></tr>`;
    for(const a of R.asientos){for(const [i,l] of a.lineas.entries()){if(k++>=400)break;
      const edit=(t==="compras"&&i===0||t==="ventas"&&i===a.lineas.length-1)&&a.gasto;
      filas.push(`<tr class="${i===0?"c-ini":""}${a.cuadra?"":" c-mal"}"><td class="mono">${i===0?escH(l.sub+"-"+l.num):""}</td><td class="mono">${escH(l.fecha)}</td><td class="mono">${edit?`<input class="c-cta" data-cgasto="${escH(a.clave)}" data-ruc="${escH(a.ruc||"")}" value="${escH(l.cuenta)}" list="concarCtas" size="8" title="${escH(a.gasto.origen)}">`:escH(l.cuenta)}${cuentaPlan(ruc,l.cuenta)?`<div class="note">${escH(cuentaPlan(ruc,l.cuenta).nombre.slice(0,26))}</div>`:""}</td><td class="mono">${escH(l.anexo)}</td><td class="mono">${escH(l.cc)}</td><td>${l.dh}</td><td class="num mono">${money(l.imp)}${l.moneda==="US"?' <span class="note">US$</span>':""}</td><td class="mono">${escH(l.tdoc)} ${escH(l.ndoc)}</td><td class="wrap">${i===0?escH(l.glosa):`<span class="note">${escH(l.glosad||"")}</span>`}</td></tr>`)}}}
  tb.innerHTML=filas.length?filas.join(""):`<tr class="empty-row"><td colspan="12">${t==="bancos"&&!CON.bancos?"Sube el extracto del banco.":"No hay asientos para esta empresa y periodo."}</td></tr>`;
  const total=M?M.filas.length:lineas;q("#concarConteo").textContent=k>400?`Mostrando 400 de ${total} (el Excel las incluye todas).`:"";
  /* bancos: movimientos */
  const mb=q("#concarMovs");mb.hidden=t!=="bancos"||!CON.movs||!CON.movs.length;
  if(!mb.hidden)renderMovsBanco();
}
function listaCuentasDatalist(ruc){
  const P=planDe(ruc);
  if(P)return P.anal.slice(0,3000).map(c=>`<option value="${c}">${escH((P.m.get(c)||{}).nombre||"")}</option>`).join("");
  return [...new Set(Object.values(CTA_DEF).flatMap(v=>String(v).split(">")).concat(Object.values(CTA.porRuc[ruc]||{}).map(x=>x.cuenta)).filter(v=>/^\d{2,}$/.test(v)))].sort().map(v=>`<option value="${v}">`).join("");
}
function renderMovsBanco(){
  const pend=CON.movs.filter(m=>m.tipo==="sin"||m.tipo==="varios"||m.tipo==="manual");
  q("#concarMovsTabla").innerHTML=CON.movs.map(m=>{const ok=m.tipo==="doc"||m.tipo==="regla"||m.tipo==="manual";
    const docs=m.candidatos&&m.candidatos.length&&m.tipo!=="doc"?`<select data-cmdoc="${m.id}"><option value="">Elegir comprobante…</option>${m.candidatos.map(i=>{const d=m.docs[i];return `<option value="${i}">${escH(d.serie)}-${escH(d.numero)} · ${escH((d.nombre||"").slice(0,28))} · ${money(d.total)}</option>`}).join("")}</select>`:"";
    return `<tr class="${ok?"":"c-pend"}"><td class="mono">${escH(m.fecha)}</td><td class="wrap">${escH(m.desc)}<div class="note mono">${escH(m.op)}</div></td><td class="num mono">${m.monto<0?money(-m.monto):""}</td><td class="num mono">${m.monto>0?money(m.monto):""}</td>
      <td>${ok?`<span class="chip ${m.tipo==="doc"?"ok":"info"}">${escH(m.nota)}</span>`:`<span class="chip warn">${escH(m.nota)}</span>`}${docs}</td>
      <td><input class="c-cta" data-cmcta="${m.id}" value="${escH(m.tipo==="manual"||m.tipo==="regla"?m.cuenta:"")}" placeholder="cuenta" list="concarCtas" size="7"> <input class="c-cta" data-cmanx="${m.id}" value="${escH((CON.manual["B|"+m.id]||{}).anexo||"")}" placeholder="anexo" size="9"></td></tr>`}).join("");
  q("#concarMovsNota").textContent=`${CON.movs.filter(m=>m.tipo==="doc").length} emparejado(s) con un comprobante, ${CON.movs.filter(m=>m.tipo==="regla").length} por palabra clave, ${pend.filter(m=>m.tipo!=="manual").length} pendiente(s).`;
}
/* panel de comprobantes cargados (ventas o compras) */
function renderCpePanel(libro){
  const C=CON.docs[libro],L=CON.leyendo&&CON.leyendo.libro===libro?CON.leyendo:null;const tieneVal=libro==="ventas"?VAL.libros.ventas.length>0:!!RC.excel;
  q("#cpeOrigenBox").hidden=!(C&&C.lista.length&&tieneVal);if(!q("#cpeOrigenBox").hidden)q("#cpeOrigen").value=CON.origen[libro]||"archivos";
  q("#cpeEstado").innerHTML=L?`<span class="chip info">Leyendo ${L.hechos} de ${L.total} archivo(s)…</span> <span class="note">Las fotos tardan unos segundos (se lee el código QR y el texto).</span>`
    :C&&(C.lista.length||C.omitidos.length)?`<b>${C.lista.length}</b> comprobante(s) leídos${C.lista.filter(d=>d.anulado).length?` (${C.lista.filter(d=>d.anulado).length} anulado(s), no van a CONCAR)`:""}${C.omitidos.length?` · <span class="chip warn">${C.omitidos.length} sin leer</span>`:""}${C.lista.some(d=>d.filasAgrupadas)?" · filas por producto agrupadas por comprobante":""}`:"";
  q("#cpeOmitidos").hidden=!(C&&C.omitidos.length);if(!(C&&C.omitidos.length))q("#cpeOmitidos").innerHTML="";if(C&&C.omitidos.length)q("#cpeOmitidos").innerHTML=`<summary>${C.omitidos.length} archivo(s) que no se pudieron leer</summary><ul>${C.omitidos.map(o=>`<li><b>${escH(o.archivo)}</b>: ${escH(o.omitido)}</li>`).join("")}</ul>`;
  /* asignar columnas de un registro de facturadora */
  const mp=q("#cpeMapeo");mp.hidden=!(C&&C.mapear);
  if(C&&C.mapear){const M=C.mapear;mp.innerHTML=`<h3 style="margin:0">Asignar columnas del registro «${escH(M.hoja)}»</h3><p class="note" style="margin:0">No reconocí algunas columnas. Elige cuál columna corresponde a cada dato; los marcados con * son obligatorios. Se recuerda para este formato y esta empresa.</p>
    <div class="map-grid">${REG_CAMPOS.map(([k,tt,req])=>`<label class="f">${escH(tt)}${req?" *":""}<select data-map="${k}"><option value="">— no tiene —</option>${M.cab.map((h,j)=>h?`<option value="${escH(h)}"${M.cols[k]===j?" selected":""}>${escH(h)}</option>`:"").join("")}</select></label>`).join("")}</div>
    <label class="check"><input type="checkbox" id="cpeMapeoGuardar" checked><span>Recordar este formato para la empresa</span></label>
    <div class="row" style="gap:8px"><button type="button" class="btn sm" id="cpeMapeoAplicar">Leer el registro</button><button type="button" class="btn ghost sm" id="cpeMapeoCancelar">Cancelar</button></div>`}
  const rv=q("#cpeRevision");const lista=C?C.lista:[];rv.hidden=!lista.length||(CON.origen[libro]==="validacion");if(rv.hidden){q("#cpeTabla").innerHTML="";q("#cpeResumen").textContent=""}
  if(rv.hidden)return;
  const ruc=C.ruc,ccs=ccDe(ruc);
  q("#cpeValidar").disabled=!!CON.validandoDocs;q("#cpeValidar").textContent=CON.validandoDocs?`Validando… ${CON.progresoDocs||""}`:"Validar con SUNAT";
  const probl=lista.filter(d=>d.problemas&&d.problemas.length).length;
  q("#cpeResumen").innerHTML=`${lista.length} comprobante(s) · ${lista.filter(d=>d.confianza==="exacto").length} exactos (XML, QR, SIRE o registro) · ${lista.filter(d=>d.fuente==="pdf").length} de PDF · ${lista.filter(d=>d.fuente==="ocr").length} de foto sin QR${probl?` · <span class="chip warn">${probl} por revisar</span>`:""}`;
  const usadas=new Set();
  q("#cpeTabla").innerHTML=lista.map(d=>{const v=libro==="ventas";const g=cuentaDe(ruc,libro,{clave:d.id,doc:v?d.receptorDoc:d.emisorRuc,desc:d.desc,nombre:v?d.receptorNombre:d.emisorNombre,tipo:d.tipo},usadas);
    const [cl,tx]=FUENTE_TXT[d.fuente]||["muted",d.fuente];const s=d.sunat;const p=d.problemas||[];
    const inp=(k,val,size,extra)=>`<input class="c-cta${extra||""}" data-cpe="${d.id}" data-k="${k}" value="${escH(val??"")}" size="${size}">`;
    return `<tr class="${d.anulado?"cpe-anul":p.length?"cpe-rev":""}"><td class="wrap" style="max-width:150px"><span class="chip ${cl}">${tx}</span><div class="note ell" title="${escH(d.archivo)}">${escH(d.archivo)}</div></td>
      <td><select data-cpe="${d.id}" data-k="tipo">${["01","03","07","08","02","12","14"].map(x=>`<option${x===d.tipo?" selected":""}>${x}</option>`).join("")}</select></td>
      <td class="mono">${inp("serie",d.serie,4)}-${inp("numero",d.numero,7)}</td><td>${inp("fecha",d.fecha,9)}</td>
      <td>${inp(v?"receptorDoc":"emisorRuc",v?d.receptorDoc:d.emisorRuc,11)}<div>${inp(v?"receptorNombre":"emisorNombre",v?d.receptorNombre:d.emisorNombre,22," c-nom")}</div></td>
      <td><select data-cpe="${d.id}" data-k="moneda"><option${d.moneda==="PEN"?" selected":""}>PEN</option><option${d.moneda==="USD"?" selected":""}>USD</option></select></td>
      <td class="num">${inp("base",d.base,8)}</td><td class="num">${inp("igv",d.igv,7)}</td><td class="num">${inp("nograv",r2c(d.exonerado+d.inafecto),7)}</td><td class="num">${inp("total",d.total,8)}</td>
      <td>${inp("cuenta",g.cuenta,8,"")}<div class="note" title="${escH(g.origen)}">${escH(g.origen)}</div>${(v?d.receptorDoc:d.emisorRuc)?`<button type="button" class="linkbtn" data-recordar="${d.id}" title="Guardar esta cuenta para este ${v?"cliente":"proveedor"}">Recordar</button>`:""}</td>
      <td><select data-cpe="${d.id}" data-k="cc"><option value="">—</option>${ccs.map(c=>`<option value="${escH(c.codigo)}"${c.codigo===g.cc?" selected":""}>${escH(c.codigo)}</option>`).join("")}</select></td>
      <td>${s?`<span class="chip ${s.resultado==="valido"?"ok":s.resultado==="error"?"warn":"bad"}" title="${escH(s.detalle||"")}">${s.resultado==="valido"?"Válido":s.resultado==="error"?"Error":"Observado"}</span>`:'<span class="note">—</span>'}</td>
      <td class="wrap" style="max-width:230px">${d.anulado?'<span class="chip muted">Anulado</span>':""}${p.map(x=>`<div class="fmt-t fmt-warn">${escH(x)}</div>`).join("")}${d.desc?`<div class="note">${escH(d.desc.slice(0,70))}</div>`:""}</td>
      <td><button type="button" class="linkbtn bad" data-cpequitar="${d.id}">Quitar</button></td></tr>`}).join("");
}
function editarDoc(libro,id,k,val){
  const C=CON.docs[libro];const d=C&&C.lista.find(x=>x.id===id);if(!d)return;
  const num=v=>{const n=montoTxt(v);return isNaN(n)?0:r2c(n)};
  if(k==="cuenta"||k==="cc"){const key=(libro==="compras"?"C|":"V|")+id;const g=cuentaDe(C.ruc,libro,{clave:id,doc:libro==="ventas"?d.receptorDoc:d.emisorRuc,desc:d.desc,nombre:libro==="ventas"?d.receptorNombre:d.emisorNombre,tipo:d.tipo},new Set());
    const m=CON.manual[key]&&typeof CON.manual[key]==="object"?CON.manual[key]:{cuenta:g.cuenta,cc:g.cc};m[k]=String(val).trim();CON.manual[key]=m}
  else if(["base","igv","total"].includes(k))d[k]=num(val);
  else if(k==="nograv"){d.exonerado=num(val);d.inafecto=0}
  else if(k==="fecha")d.fecha=fechaCpe(val)||String(val).trim();
  else if(k==="serie")d.serie=String(val).toUpperCase().replace(/\s+/g,"");
  else if(k==="numero")d.numero=String(val).replace(/\D/g,"").replace(/^0+(?=\d)/,"");
  else d[k]=String(val).trim();
  if(k==="emisorNombre"||k==="receptorNombre")d[k]=String(val).toUpperCase().trim();
  if(k==="serie"||k==="numero")delete d.dudaNumero;
  d.sunat=null;revisarDoc(d,libro,C.ruc);renderConcar();
}
async function recordarCuentaDoc(libro,id){
  const C=CON.docs[libro];const d=C&&C.lista.find(x=>x.id===id);if(!d)return;
  const doc=libro==="ventas"?d.receptorDoc:d.emisorRuc;const g=cuentaDe(C.ruc,libro,{clave:id,doc,desc:d.desc,nombre:libro==="ventas"?d.receptorNombre:d.emisorNombre,tipo:d.tipo},new Set());
  if(!/^\d{8,11}$/.test(doc)){aviso("Falta el RUC o DNI");return}
  if(await guardarCuentas(C.ruc,[{grupo:libro,clave:(libro==="compras"?"prov:":"cli:")+doc,cuenta:g.cuenta,valor:g.cc||""}])){delete CON.manual[(libro==="compras"?"C|":"V|")+id];aviso(`Cuenta ${g.cuenta}${g.cc?` (centro de costo ${g.cc})`:""} guardada para ${doc}`);renderConcar()}
}
/* panel de planilla: registro o beneficios sociales y centro de costo por trabajador */
function renderPlanillaPanel(ruc,a){
  qa("#plSubTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.plsub===CON.plSub)));
  const box=q("#plTrab");if(!a||a.ruc!==ruc){box.innerHTML="";q("#plTrabBox").hidden=true;return}
  q("#plTrabBox").hidden=false;const X=a._x||{porFila:{}},ccs=ccDe(ruc),base=ctaConf(ruc,"general","centro_costo");
  const areas=[...new Set(a.trabajadores.map(w=>(X.porFila[w.fila]||{}).area).filter(Boolean))].sort();
  q("#plTrabSum").textContent=`Centro de costo de cada trabajador (${a.trabajadores.filter(w=>ccTrab(ruc,w.doc)).length} de ${a.trabajadores.length} asignados)`;
  box.innerHTML=`<p class="note" style="margin:0">Se recuerda de un mes a otro. Los que no tienen centro de costo usan el de la empresa${base?` (${escH(base)} ${escH(ccNombre(ruc,base))})`:""}. Solo se pone en las cuentas que lo piden${planDe(ruc)?" según tu plan de cuentas":" (gastos de la clase 6)"}.</p>
    ${areas.length?`<div class="row" style="gap:8px;align-items:flex-end"><label class="f">Área / proyecto<select id="plAreaSel">${areas.map(x=>`<option>${escH(x)}</option>`).join("")}</select></label><label class="f">Centro de costo<select id="plAreaCC">${ccs.map(c=>`<option value="${escH(c.codigo)}">${escH(c.codigo)} · ${escH(c.nombre)}</option>`).join("")}</select></label><button type="button" class="btn ghost sm" id="plAreaAplicar">Aplicar a toda el área</button></div>`:""}
    <div class="scroll" style="max-height:340px"><table class="cfg-tbl"><thead><tr><th>DNI</th><th>Trabajador</th><th>Área / proyecto</th><th>Planilla</th><th>Centro de costo</th></tr></thead><tbody>
    ${a.trabajadores.map(w=>{const ex=X.porFila[w.fila]||{};const v=CON.ccEdit[w.doc]!=null?CON.ccEdit[w.doc]:ccTrab(ruc,w.doc);return `<tr><td class="mono">${escH(w.doc)}</td><td>${escH(w.nombre)}</td><td class="note">${escH(ex.area||"")}</td><td class="note">${escH(ex.tipo||"")}</td>
      <td><select data-plcc="${escH(w.doc)}" data-nombre="${escH(w.nombre)}"><option value="">— por defecto —</option>${ccs.map(c=>`<option value="${escH(c.codigo)}"${c.codigo===v?" selected":""}>${escH(c.codigo)} · ${escH(c.nombre)}</option>`).join("")}</select></td></tr>`}).join("")}</tbody></table></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn sm" id="plTrabGuardar"${DB.v9sql?"":" disabled title=\"Ejecuta supabase_actualizacion_v9.sql\""}>Guardar centros de costo</button></div>`;
}
/* pestaña Plan de cuentas */
function renderPlanCfg(ruc){
  const box=q("#concarPlanBox");if(!/^\d{11}$/.test(ruc)){box.innerHTML=`<p class="note">Elige la empresa en la barra de arriba.</p>`;return}
  const P=planDe(ruc),e=DB.empresas.find(x=>x.ruc===ruc),b=nrm(CON.planBuscar||"");
  const lista=P?[...P.m.values()].filter(x=>!b||x.cuenta.startsWith(b)||nrm(x.nombre).includes(b)):[];
  box.innerHTML=`<p class="note" style="margin:0">Empresa: <b>${escH(e?e.nombre:ruc)}</b>. ${P?`${P.m.size} cuentas (${P.anal.length} de movimiento).`:PLAN.cargando[ruc]?"Leyendo el plan…":"Todavía no tiene plan de cuentas."} ${DB.v9sql?"":"<b>Para guardarlo ejecuta supabase_actualizacion_v9.sql.</b>"}</p>
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
      <label class="btn sm"${DB.v9sql?"":" aria-disabled=\"true\""}><input type="file" id="planArchivo" accept=".xlsx,.xls,.csv" hidden${DB.v9sql?"":" disabled"}>Importar plan de CONCAR (Excel)</label>
      <label class="check"><input type="checkbox" id="planReemplazar"><span>Quitar las cuentas que no estén en el archivo</span></label>
    </div>
    <p class="note" style="margin:0">En CONCAR: <b>Reportes → Plan de cuentas</b> → exportar a Excel. Se leen la cuenta, la descripción, si es de movimiento («Tip. Cta.»), si pide anexo («Ane») y centro de costo («Cen. Cos.»).</p>
    <div class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:10px">
      <label class="f">Cuenta<input id="planNCta" size="9" inputmode="numeric" maxlength="12"></label><label class="f">Nombre<input id="planNNom" size="30"></label>
      <label class="check" style="align-self:flex-end"><input type="checkbox" id="planNCC"><span>Pide centro de costo</span></label><label class="f">Anexo<select id="planNAne"><option value="">—</option><option value="C">C cliente</option><option value="P">P proveedor</option><option value="T">T trabajador</option><option value="B">B banco</option><option value="O">O otro</option></select></label>
      <button type="button" class="btn ghost sm" id="planAgregar"${DB.v9sql?"":" disabled"}>Agregar o actualizar</button></div>
    <label class="f">Buscar<input type="search" id="planBuscar" value="${escH(CON.planBuscar||"")}" placeholder="Cuenta o nombre" style="max-width:260px"></label>
    <div class="scroll" style="max-height:460px"><table class="cfg-tbl"><thead><tr><th>Cuenta</th><th>Nombre</th><th>Movimiento</th><th>Anexo</th><th>C. costo</th><th></th></tr></thead><tbody>
    ${lista.slice(0,300).map(x=>`<tr${x.analitica?"":' class="plan-tit"'}><td class="mono">${escH(x.cuenta)}</td><td>${escH(x.nombre)}</td><td>${x.analitica?"Sí":'<span class="note">título</span>'}</td><td class="mono">${escH(x.anexo)}</td><td>${x.pide_cc?'<span class="chip info">Sí</span>':""}</td><td><button type="button" class="linkbtn bad" data-planquitar="${escH(x.cuenta)}">Quitar</button></td></tr>`).join("")||`<tr class="empty-row"><td colspan="6">${P?"Ninguna cuenta coincide.":"Importa el plan o agrega cuentas."}</td></tr>`}</tbody></table></div>
    ${lista.length>300?`<p class="note">Mostrando 300 de ${lista.length}: usa el buscador.</p>`:""}`;
}
/* pestaña Reglas por descripción */
function renderReglasCfg(ruc){
  const box=q("#concarReglasBox");if(!/^\d{11}$/.test(ruc)){box.innerHTML=`<p class="note">Elige la empresa en la barra de arriba.</p>`;return}
  const ccs=ccDe(ruc),e=DB.empresas.find(x=>x.ruc===ruc);
  const fila=(libro,r)=>`<tr><td>${libro==="compras"?"Compras":"Ventas"}</td><td>${escH(r.palabras.join(", "))}</td><td class="mono">${escH(r.cuenta)}${cuentaPlan(ruc,resolverCuenta(ruc,r.cuenta))?`<div class="note">${escH(cuentaPlan(ruc,resolverCuenta(ruc,r.cuenta)).nombre)}</div>`:""}</td><td class="mono">${escH(r.valor||"")}</td><td><button type="button" class="linkbtn bad" data-cfgdel="${libro}|${escH(r.clave)}">Quitar</button></td></tr>`;
  const prov=[...reglas(ruc,"compras","prov:").map(r=>["compras",r]),...reglas(ruc,"ventas","cli:").map(r=>["ventas",r])];
  box.innerHTML=`<p class="note" style="margin:0">Empresa: <b>${escH(e?e.nombre:ruc)}</b>. La cuenta de cada comprobante se elige en este orden: <b>1)</b> la que cambias a mano, <b>2)</b> la regla del proveedor o cliente, <b>3)</b> la palabra de la descripción o de la razón social, <b>4)</b> la regla por tipo de comprobante y <b>5)</b> la cuenta por defecto.</p>
    <h3 style="margin:6px 0 0">Palabras de la descripción → cuenta</h3>
    <div class="row" style="gap:8px;align-items:flex-end;flex-wrap:wrap"><label class="f">Libro<select id="regLibro"><option value="compras">Compras (gasto)</option><option value="ventas">Ventas (ingreso)</option></select></label>
      <label class="f">Palabras (separadas por coma)<input id="regPal" size="28" placeholder="alquiler, arrendamiento"></label><label class="f">Cuenta<input id="regCta" size="9" list="concarCtas"></label>
      <label class="f">Centro de costo<select id="regCC"><option value="">—</option>${ccs.map(c=>`<option value="${escH(c.codigo)}">${escH(c.codigo)} · ${escH(c.nombre)}</option>`).join("")}</select></label>
      <button type="button" class="btn ghost sm" id="regAgregar"${DB.v7?"":" disabled"}>Agregar regla</button></div>
    <div class="scroll"><table class="cfg-tbl"><thead><tr><th>Libro</th><th>Palabras</th><th>Cuenta</th><th>C. costo</th><th></th></tr></thead><tbody>${[...reglasPalabra(ruc,"compras").map(r=>fila("compras",r)),...reglasPalabra(ruc,"ventas").map(r=>fila("ventas",r))].join("")||`<tr class="empty-row"><td colspan="5">Sin reglas todavía. Ejemplo: «combustible, gasolina, gasohol» → 6591… (según tu plan).</td></tr>`}</tbody></table></div>
    <h3 style="margin:6px 0 0">Por proveedor o cliente</h3><p class="note" style="margin:0">Se agregan solas con «Recordar para este proveedor/cliente» al revisar los comprobantes, o al cambiar la cuenta en la tabla de asientos.</p><div class="row" style="gap:8px;align-items:flex-end"><label class="f">Libro<select id="cfgNuevoLibro"><option value="compras">Compras (proveedor)</option><option value="ventas">Ventas (cliente)</option></select></label><label class="f">RUC o DNI<input id="cfgNuevoRuc" maxlength="11" size="12" inputmode="numeric"></label><label class="f">Cuenta<input id="cfgNuevoCta" size="9" list="concarCtas"></label><button type="button" class="btn ghost sm" id="cfgNuevoProv"${DB.v7?"":" disabled"}>Agregar</button></div>
    <div class="scroll"><table class="cfg-tbl"><thead><tr><th>Libro</th><th>RUC / DNI</th><th>Cuenta</th><th>C. costo</th><th></th></tr></thead><tbody>${prov.map(([l,r])=>`<tr><td>${l==="compras"?"Compras":"Ventas"}</td><td class="mono">${escH(r.clave.slice(r.clave.indexOf(":")+1))}</td><td class="mono">${escH(r.cuenta)}</td><td class="mono">${escH(r.valor||"")}</td><td><button type="button" class="linkbtn bad" data-cfgdel="${l}|${escH(r.clave)}">Quitar</button></td></tr>`).join("")||`<tr class="empty-row"><td colspan="5">Sin reglas todavía.</td></tr>`}</tbody></table></div>`;
}
/* pestaña Centros de costo */
function renderCCCfg(ruc){
  const box=q("#concarCCBox");if(!/^\d{11}$/.test(ruc)){box.innerHTML=`<p class="note">Elige la empresa en la barra de arriba.</p>`;return}
  const lista=CON.ccLista&&CON.ccLista.ruc===ruc?CON.ccLista.items:ccDe(ruc).map(x=>({...x}));CON.ccLista={ruc,items:lista};
  const base=ctaConf(ruc,"general","centro_costo"),e=DB.empresas.find(x=>x.ruc===ruc),guardados=!!(CCS.porRuc[ruc]&&CCS.porRuc[ruc].length);
  box.innerHTML=`<p class="note" style="margin:0">Empresa: <b>${escH(e?e.nombre:ruc)}</b>. ${guardados?"":"Se muestran los centros de costo básicos (100, 200, 300, 400): cámbialos si hace falta y pulsa «Guardar»."} Los códigos deben ser los mismos de tu CONCAR (tabla 05).</p>
    <div class="scroll"><table class="cfg-tbl"><thead><tr><th>Código</th><th>Nombre</th><th></th></tr></thead><tbody>${lista.map((c,i)=>`<tr><td><input data-ccc="${i}" value="${escH(c.codigo)}" size="7" maxlength="6"></td><td><input data-ccn="${i}" value="${escH(c.nombre)}" size="28"></td><td><button type="button" class="linkbtn bad" data-ccquitar="${i}">Quitar</button></td></tr>`).join("")}</tbody></table></div>
    <div class="row" style="gap:8px"><button type="button" class="btn ghost sm" id="ccAgregar">Agregar centro de costo</button></div>
    <label class="f" style="max-width:320px">Centro de costo por defecto de la empresa<select id="ccBase"><option value="">— ninguno —</option>${lista.map(c=>`<option value="${escH(c.codigo)}"${c.codigo===base?" selected":""}>${escH(c.codigo)} · ${escH(c.nombre)}</option>`).join("")}</select></label>
    <p class="note" style="margin:0">Se usa en planilla para los trabajadores sin centro de costo y en ventas y compras cuando la cuenta lo pide y no hay una regla con centro de costo.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="ccGuardar"${DB.v9sql?"":" disabled title=\"Ejecuta supabase_actualizacion_v9.sql\""}>Guardar</button></div>`;
}

/* ---------- 11. Cuentas de la empresa (con lo nuevo de planilla, ventas y el formato de compras) ---------- */
const CFG_PLANILLA2=[["sueldo_oficina","Sueldos · planilla de oficina"],["sueldo_operativa","Sueldos · planilla operativa / obra"],["ingreso","Sueldos · sin tipo de planilla"],["0909","Movilidad (por trabajador)"],
  ["vac_pagada","Vacaciones pagadas (contra la provisión)"],["grati_pagada","Gratificación pagada (contra la provisión)"],["cts_pagada","CTS pagada (contra la provisión)"],["afp","AFP (anexo = RUC de la AFP)"],["0605","Renta de 5ta (por trabajador)"],["0607","ONP"],["07","Otros descuentos"],["neto","Neto por pagar (por trabajador)"]];
const CFG_BBSS=[["prov_grati","Gasto gratificación + bonificación"],["prov_grati_h","Gratificaciones por pagar"],["prov_cts","Gasto CTS"],["prov_cts_h","CTS por pagar"],["prov_vac","Gasto vacaciones"],["prov_vac_h","Vacaciones por pagar"]];
function renderCuentasCfg(ruc){
  const box=q("#concarCuentas");const e=DB.empresas.find(x=>x.ruc===ruc);
  if(!/^\d{11}$/.test(ruc)){box.innerHTML=`<p class="note">Elige la empresa en la barra de arriba.</p>`;return}
  const campo=(g,k,t)=>{const v=ctaConf(ruc,g,k),d=CTA_DEF[ctaKey(g,k)]||"",r=planDe(ruc)&&d&&!/>/.test(d)?resolverCuenta(ruc,d):d;return `<label class="f">${escH(t)}<input data-cfg="${g}|${k}" value="${escH(v)}" placeholder="${escH(r)}" list="concarCtas" size="9"></label>`};
  const texto=(g,k,t,ph)=>`<label class="f">${escH(t)}<input data-cfg="${g}|${k}" data-texto="1" value="${escH(ctaConf(ruc,g,k))}" placeholder="${escH(ph)}" size="24"></label>`;
  const a=planillaDatos();
  const codigos=[...new Set([...(a&&a.ruc===ruc?a.trabajadores.flatMap(w=>w.lineas.map(l=>l.code)):[])].filter(c=>/^08/.test(c)))].sort();
  const reglasTipo=reglas(ruc,"compras","tipo:"),palabras=reglas(ruc,"bancos","palabra:");
  box.innerHTML=`<p class="note">Empresa: <b>${escH(e?e.nombre:ruc)}</b>. Los recuadros vacíos usan la cuenta sugerida (en gris)${planDe(ruc)?", ya adaptada a tu plan de cuentas":""}. Las reglas por descripción y por proveedor están en <button type="button" class="linkbtn" data-ctab="reglas">Reglas por descripción</button>. ${DB.v7?"":"<b>Para guardar ejecuta supabase_actualizacion_v7.sql.</b>"}</p>
  <div class="cfg-grid">
   <section><h3>General</h3><div class="row">${CFG_GENERAL.filter(([k])=>k!=="centro_costo").map(([k,t])=>campo("general",k,t)).join("")}</div><p class="note" style="margin:4px 0 0">El centro de costo por defecto se elige en <button type="button" class="linkbtn" data-ctab="cc">Centros de costo</button>.</p>
     <h4>Tipo de documento de CONCAR (tabla 06)</h4><div class="row">${CFG_TDOC.map(([k,t])=>campo("general","tdoc:"+k,`${k} ${t}`)).join("")}</div></section>
   <section><h3>Ventas</h3><div class="row">${[...CFG_VENTAS,["icbper","ICBPER (impuesto a las bolsas)"]].map(([k,t])=>campo("ventas",k,t)).join("")}</div></section>
   <section><h3>Compras</h3><div class="row">${CFG_COMPRAS.map(([k,t])=>campo("compras",k,t)).join("")}</div>
     <h4>Cuenta de gasto por tipo de comprobante</h4><div class="row">${["12","14","50","91"].map(t=>campo("compras","tipo:"+t,`${t} ${TIPO_CP[t]||""}`)).join("")}</div>${reglasTipo.filter(r=>!["tipo:12","tipo:14","tipo:50","tipo:91"].includes(r.clave)).map(r=>campo("compras",r.clave,r.clave)).join("")}</section>
   <section><h3>Planilla · registro de planilla</h3><div class="row">${CFG_PLANILLA2.map(([k,t])=>campo("planilla",k,t)).join("")}</div>
     <h4>Aportes del empleador («debe&gt;haber», por ejemplo 6271&gt;4031)</h4><div class="row">${[...codigos,"0804","0811"].filter((c,i,s)=>s.indexOf(c)===i).map(c=>campo("planilla",c,`${c}${PLAME_NOMBRE(c)}`)).join("")}${campo("planilla","08","Otros aportes 08xx")}</div>
     <h3>Planilla · provisión de beneficios sociales</h3><div class="row">${CFG_BBSS.map(([k,t])=>campo("planilla",k,t)).join("")}</div>
     <h4>Textos del asiento</h4><div class="row">${texto("planilla","glosa","Glosa de la planilla","PLANILLA {MES} {AÑO}")}${texto("planilla","glosa_bbss","Glosa de beneficios sociales","PROV. BBSS {MES} {AÑO}")}${texto("planilla","ndoc","Número de documento (PL)","{MM}-{AAAA}")}</div>
     <p class="note" style="margin:0">Usa {MES}, {AÑO}, {MM} y {AA}. Las cuentas que en tu plan piden anexo van por trabajador (anexo = DNI); las demás se suman.</p></section>
   <section><h3>Bancos</h3><div class="row">${CFG_BANCOS.map(([k,t])=>campo("bancos",k,t)).join("")}</div>
     <h4>Palabras clave del extracto → cuenta</h4><div class="row">${[...new Set([...Object.keys(CTA_DEF).filter(k=>k.startsWith("bancos|palabra:")).map(k=>k.slice(7)),...palabras.map(r=>r.clave)])].map(k=>campo("bancos",k,k.slice(8))).join("")}</div>
     <div class="row"><label class="f">Palabra<input id="cfgNuevaPal" size="12"></label><label class="f">Cuenta<input id="cfgNuevaPalCta" size="8" list="concarCtas"></label><button type="button" class="btn ghost sm" id="cfgNuevaPalBtn" style="align-self:flex-end">Agregar</button></div></section>
  </div>
  <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="cfgGuardar"${DB.v7?"":" disabled"}>Guardar cuentas</button></div>`;
}
async function guardarCuentasForm(){
  const {ruc}=concarEmpresa();const lista=[];
  qa("#concarCuentas [data-cfg]").forEach(i=>{const [g,...k]=i.dataset.cfg.split("|");if(i.dataset.texto)lista.push({grupo:g,clave:k.join("|"),valor:i.value.trim().slice(0,60)});else lista.push({grupo:g,clave:k.join("|"),cuenta:i.value.trim()})});
  const malas=lista.filter(x=>x.cuenta&&!/^(\d{1,12}|\d{2,12}>\d{2,12}|[A-Z0-9]{1,6})$/i.test(x.cuenta));
  if(malas.length){aviso(`Revisa: «${malas[0].cuenta}» no es una cuenta válida`);return}
  const P=planDe(ruc);if(P){const no=lista.filter(x=>x.cuenta&&/^\d+$/.test(x.cuenta)&&x.cuenta.length>=4&&!P.m.get(x.cuenta)&&!P.anal.some(a=>a.startsWith(x.cuenta)));if(no.length){aviso(`La cuenta ${no[0].cuenta} no existe en el plan de cuentas de la empresa`);return}}
  if(await guardarCuentas(ruc,lista)){aviso("Cuentas guardadas");renderConcar()}
}
/* cambiar la cuenta de un comprobante desde la tabla de asientos o de la carga masiva */
function cambiarCuentaAsiento(el){
  const v=el.value.trim();if(v&&!/^\d{2,12}$/.test(v)){aviso("Cuenta no válida");return}
  const clave=el.dataset.cgasto,doc=String(el.dataset.ruc||"").replace(/\D/g,""),libro=clave.startsWith("V|")?"ventas":"compras";const {ruc}=concarEmpresa();
  if(/^\d{8,11}$/.test(doc)&&v){guardarCuentas(ruc,[{grupo:libro,clave:(libro==="compras"?"prov:":"cli:")+doc,cuenta:v,valor:((CTA.porRuc[ruc]||{})[ctaKey(libro,(libro==="compras"?"prov:":"cli:")+doc)]||{}).valor||""}]).then(ok=>{if(ok){aviso(`Cuenta ${v} guardada para ${libro==="compras"?"el proveedor":"el cliente"} ${doc}`);renderConcar()}})}
  else{const m=CON.manual[clave]&&typeof CON.manual[clave]==="object"?CON.manual[clave]:{};m.cuenta=v;CON.manual[clave]=m;renderConcar()}
}
async function guardarConfigSimple(ruc,clave,valor){
  if(DB.v7&&await guardarCuentas(ruc,[{grupo:"general",clave,valor}]))return;
  const m=(CTA.porRuc[ruc]=CTA.porRuc[ruc]||{});m[ctaKey("general",clave)]={cuenta:"",haber:"",valor};
}
function enlazarV92(){
  const sec=q("#sec-concar");let tPlan=null;
  q("#cpeArchivos").addEventListener("change",e=>{const fs=[...e.target.files];e.target.value="";if(fs.length)cargarComprobantes(fs,CON.tab)});
  const dz=q("#cpeDrop");dz.addEventListener("dragover",e=>{e.preventDefault();dz.classList.add("over")});dz.addEventListener("dragleave",()=>dz.classList.remove("over"));
  dz.addEventListener("drop",e=>{e.preventDefault();dz.classList.remove("over");const fs=[...e.dataTransfer.files];if(fs.length)cargarComprobantes(fs,CON.tab)});
  sec.addEventListener("click",e=>{
    const t=e.target;
    if(t.closest("#cpeValidar")){validarDocsSunat(CON.tab);return}
    if(t.closest("#cpeQuitarTodo")){CON.docs[CON.tab]=null;CON.origen[CON.tab]="";renderConcar();return}
    const qd=t.closest("[data-cpequitar]");if(qd){const C=CON.docs[CON.tab];if(C){C.lista=C.lista.filter(d=>d.id!==qd.dataset.cpequitar);renderConcar()}return}
    const rc=t.closest("[data-recordar]");if(rc){recordarCuentaDoc(CON.tab,rc.dataset.recordar);return}
    if(t.closest("#cpeMapeoAplicar")){aplicarMapeo(CON.tab);return}
    if(t.closest("#cpeMapeoCancelar")){const C=CON.docs[CON.tab];if(C)C.mapear=null;renderConcar();return}
    const ps=t.closest("[data-plsub]");if(ps){CON.plSub=ps.dataset.plsub;renderConcar();return}
    if(t.closest("#plTrabGuardar")){const {ruc}=concarEmpresa();const lista=Object.entries(CON.ccEdit).map(([doc,cc])=>({doc,cc,nombre:(qa(`[data-plcc="${doc}"]`)[0]||{dataset:{}}).dataset.nombre||""}));
      if(!lista.length){aviso("No cambiaste ningún centro de costo");return}guardarCCTrab(ruc,lista).then(ok=>{if(ok){CON.ccEdit={};aviso(`${lista.length} centro(s) de costo guardados`);renderConcar()}});return}
    if(t.closest("#plAreaAplicar")){const a=planillaDatos();const area=q("#plAreaSel").value,cc=q("#plAreaCC").value;if(!a)return;let n=0;for(const w of a.trabajadores)if(((a._x.porFila[w.fila]||{}).area||"")===area){CON.ccEdit[w.doc]=cc;n++}aviso(`${n} trabajador(es) de «${area}» con el centro de costo ${cc}: pulsa «Guardar centros de costo»`);renderConcar();return}
    if(t.closest("#planAgregar")){const {ruc}=concarEmpresa();const c=q("#planNCta").value.trim(),n=q("#planNNom").value.trim();if(!/^\d{2,12}$/.test(c)||!n){aviso("Escribe la cuenta (solo números) y el nombre");return}
      guardarCuentaPlan(ruc,{cuenta:c,nombre:n.toUpperCase().slice(0,120),analitica:true,anexo:q("#planNAne").value,pide_cc:q("#planNCC").checked,moneda:""}).then(ok=>{if(ok){aviso(`Cuenta ${c} guardada`);renderConcar()}});return}
    const pq=t.closest("[data-planquitar]");if(pq){const {ruc}=concarEmpresa();const c=pq.dataset.planquitar;confirmar("Quitar cuenta",`¿Quitar la cuenta ${c} del plan de cuentas de esta empresa en la página? (En CONCAR no cambia nada.)`,"Quitar").then(ok=>{if(ok)quitarCuentaPlan(ruc,c).then(()=>renderConcar())});return}
    if(t.closest("#regAgregar")){const {ruc}=concarEmpresa();const pal=q("#regPal").value.split(",").map(s=>nrm(s).replace(/[^A-Z0-9Ñ ]/g," ").replace(/\s+/g," ").trim()).filter(Boolean),c=q("#regCta").value.trim();
      if(!pal.length||!/^\d{2,12}$/.test(c)){aviso("Escribe al menos una palabra y la cuenta");return}
      guardarCuentas(ruc,[{grupo:q("#regLibro").value,clave:("pal:"+pal.join(",")).slice(0,120),cuenta:c,valor:q("#regCC").value}]).then(ok=>{if(ok){aviso("Regla agregada");renderConcar()}});return}
    if(t.closest("#ccAgregar")){CON.ccLista.items.push({codigo:"",nombre:""});renderConcar();return}
    const cq=t.closest("[data-ccquitar]");if(cq){CON.ccLista.items.splice(+cq.dataset.ccquitar,1);renderConcar();return}
    if(t.closest("#ccGuardar")){const {ruc}=concarEmpresa();const it=CON.ccLista.items.map(x=>({codigo:String(x.codigo||"").trim().toUpperCase(),nombre:String(x.nombre||"").trim()})).filter(x=>x.codigo||x.nombre);
      const mal=it.find(x=>!/^[A-Z0-9]{1,6}$/.test(x.codigo));if(mal){aviso(`Código «${mal.codigo}» no válido: hasta 6 letras o números`);return}
      if(new Set(it.map(x=>x.codigo)).size!==it.length){aviso("Hay códigos repetidos");return}
      const base=q("#ccBase").value;
      guardarCentros(ruc,it).then(async ok=>{if(!ok)return;await guardarCuentas(ruc,[{grupo:"general",clave:"centro_costo",cuenta:base}]);CON.ccLista=null;aviso("Centros de costo guardados");renderConcar()});return}
  });
  sec.addEventListener("change",e=>{
    const t=e.target;
    if(t.matches("[data-cpe]")){editarDoc(CON.tab,t.dataset.cpe,t.dataset.k,t.value);return}
    if(t.id==="cpeOrigen"){CON.origen[CON.tab]=t.value;renderConcar();return}
    if(t.id==="concarFormato"){const {ruc}=concarEmpresa();guardarConfigSimple(ruc,"formato_compras",t.value).then(()=>renderConcar());return}
    if(t.id==="concarMasivoCtas"){const {ruc}=concarEmpresa();guardarConfigSimple(ruc,"masivo_cuentas",t.checked?"S":"N").then(()=>renderConcar());return}
    if(t.matches("[data-revisado]")){CON.revisado[t.dataset.revisado]=t.checked;renderConcar();return}
    if(t.matches("[data-plcc]")){CON.ccEdit[t.dataset.plcc]=t.value;return}
    if(t.id==="planArchivo"){const f=t.files[0];t.value="";if(f)importarPlan(f,q("#planReemplazar").checked);return}
    if(t.id==="ccBase")return;
  });
  sec.addEventListener("input",e=>{
    const t=e.target;
    if(t.id==="planBuscar"){CON.planBuscar=t.value;clearTimeout(tPlan);tPlan=setTimeout(()=>{renderConcar();const i=q("#planBuscar");if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},300);return}
    if(t.matches("[data-ccc]")){CON.ccLista.items[+t.dataset.ccc].codigo=t.value;return}
    if(t.matches("[data-ccn]")){CON.ccLista.items[+t.dataset.ccn].nombre=t.value;return}
  });
}

/* ---------- 8f. Imagen de portada del inicio de sesión ----------
   Se guarda en Supabase Storage (espacio público «portada») para que se vea antes de iniciar sesión.
   La imagen se reduce en el navegador (máx. 1920 px, JPG) antes de subirla. */
const PORTADA={bucket:"portada",archivo:"portada.jpg",max:10*1024*1024,lado:1920};
let portadaVersion=Math.floor(Date.now()/60000);
function urlPortada(){
  if(!sb)return null;
  const {data}=sb.storage.from(PORTADA.bucket).getPublicUrl(PORTADA.archivo);
  const u=data&&data.publicUrl;if(!u)return null;
  return /^https?:/.test(u)?`${u}${u.includes("?")?"&":"?"}v=${portadaVersion}`:u;
}
let portadaActual=null;
function aplicarPortada(url){
  portadaActual=url||null;
  const val=url?`url("${url.replace(/"/g,"%22")}")`:"";
  const lb=document.querySelector(".login-brand");
  if(lb){if(val){lb.style.setProperty("--portada",val);lb.classList.add("con-portada")}else{lb.style.removeProperty("--portada");lb.classList.remove("con-portada")}}
  const pv=q("#portadaVista");if(pv){if(val)pv.style.setProperty("--portada",val);else pv.style.removeProperty("--portada")}
  if(pv){const t=pv.querySelector(".pv-txt");if(t)t.classList.toggle("pv-def",!val&&fotoLoginOk)}
  const st=q("#portadaEstado");if(st&&!st.dataset.fijo)st.textContent=val?"Portada personalizada activa.":fotoLoginOk?"Sin imagen propia: se muestra la foto predeterminada de Lima.":"Sin imagen: se muestra la ilustración de INORDER.";
  const qb=q("#portadaQuitar");if(qb)qb.disabled=!val;
}
/* foto predeterminada de la pantalla de inicio (Unsplash); si no carga, queda la ilustración */
const FOTO_LOGIN="https://images.unsplash.com/photo-1730063527014-479bdcd9d836?auto=format&fit=crop&w=1920&q=70";
let fotoLoginOk=false;
function cargarFotoLogin(){
  const img=new Image();
  img.onload=()=>{fotoLoginOk=true;const lb=document.querySelector(".login-brand");if(lb)lb.classList.add("con-foto");
    aplicarPortada(portadaActual)};
  img.onerror=()=>{fotoLoginOk=false};
  img.src=FOTO_LOGIN;
}
function cargarPortada(){
  const u=urlPortada();if(!u){aplicarPortada(null);return Promise.resolve(false)}
  return new Promise(ok=>{const img=new Image();img.onload=()=>{aplicarPortada(u);ok(true)};img.onerror=()=>{aplicarPortada(null);ok(false)};img.src=u});
}
/* reduce la imagen a 1920 px como máximo y la convierte a JPG */
function reducirImagen(file){
  return new Promise((ok,ko)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      const k=Math.min(1,PORTADA.lado/Math.max(img.naturalWidth,img.naturalHeight));
      const w=Math.round(img.naturalWidth*k),h=Math.round(img.naturalHeight*k);
      const c=document.createElement("canvas");c.width=w;c.height=h;const g=c.getContext("2d");
      g.fillStyle="#0d2b28";g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);URL.revokeObjectURL(url);
      c.toBlob(b=>b?ok({blob:b,w,h}):ko(new Error("No se pudo procesar la imagen")),"image/jpeg",0.84);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);ko(new Error("El archivo no es una imagen válida"))};
    img.src=url;
  });
}
async function subirPortada(file){
  const st=q("#portadaEstado");q("#portadaSql").hidden=true;
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)){aviso("La portada debe ser una imagen JPG, PNG o WEBP");return}
  if(file.size>PORTADA.max){aviso(`La imagen pesa ${(file.size/1048576).toFixed(1)} MB; el máximo es 10 MB`);return}
  st.dataset.fijo="1";st.textContent="Preparando la imagen…";
  try{
    const {blob,w,h}=await reducirImagen(file);
    if(w<800)aviso("La imagen es pequeña: puede verse borrosa en pantallas grandes");
    st.textContent="Subiendo…";
    const {error}=await sb.storage.from(PORTADA.bucket).upload(PORTADA.archivo,blob,{upsert:true,contentType:"image/jpeg",cacheControl:"60"});
    if(error)throw error;
    portadaVersion=Date.now();delete st.dataset.fijo;
    await cargarPortada();aviso(`Portada actualizada (${w} × ${h} px)`);
  }catch(err){
    delete st.dataset.fijo;const m=String(err&&err.message||err);
    if(/bucket not found|not found|does not exist/i.test(m)){q("#portadaSql").hidden=false;st.textContent="Falta preparar el espacio para la imagen en Supabase."}
    else if(/row-level security|policy|unauthorized|403/i.test(m)){q("#portadaSql").hidden=false;st.textContent="Supabase no permitió guardar la imagen."}
    else st.textContent="No se pudo subir: "+m;
    aviso("No se pudo guardar la portada");
  }
}
async function quitarPortada(){
  if(!await confirmar("Quitar imagen de portada","La pantalla de inicio volverá a mostrar la ilustración de INORDER.","Quitar"))return;
  const {error}=await sb.storage.from(PORTADA.bucket).remove([PORTADA.archivo]);
  if(error){aviso("No se pudo quitar: "+mensajeError(error));return}
  portadaVersion=Date.now();aplicarPortada(null);aviso("Portada quitada");
}

/* ---------- 8d. Sugerencias y comentarios ---------- */
const SUG_TIPO={sugerencia:["info","Sugerencia"],comentario:["muted","Comentario"],error:["bad","Reporte de error"],consulta:["warn","Consulta"]};
const SUG_EST={nuevo:["info","Nuevo"],en_revision:["warn","En revisión"],resuelto:["ok","Resuelto"],descartado:["muted","Descartado"]};
const SUG_PRI={baja:["muted","Prioridad baja"],media:["info","Prioridad media"],alta:["bad","Prioridad alta"]};
function renderSugerencias(){
  if(!DB.user)return;
  q("#sugV3").hidden=DB.v3;q("#sugEnviar").disabled=!DB.v3;
  const t=q("#sugBuscar").value.trim().toUpperCase(),ft=q("#sugFTipo").value,fe=q("#sugFEstado").value;
  const l=DB.sugerencias.filter(s=>(!ft||s.tipo===ft)&&(!fe||(fe==="abiertos"?["nuevo","en_revision"].includes(s.estado):s.estado===fe))
    &&(!t||`${s.titulo} ${s.mensaje} ${s.respuesta} ${s.autor_email} ${s.seccion}`.toUpperCase().includes(t))).sort((a,b)=>String(b.creado_en).localeCompare(String(a.creado_en)));
  const ab=DB.sugerencias.filter(s=>["nuevo","en_revision"].includes(s.estado)).length;
  q("#sugConteo").textContent=`${l.length} de ${DB.sugerencias.length} · ${ab} abierta(s)`;
  const chip=(m,k)=>{const [c,x]=m[k]||["muted",k];return `<span class="chip ${c}">${x}</span>`};
  q("#sugLista").innerHTML=l.length?l.map(s=>{const mio=s.autor_id===DB.user.id;return `<article class="panel sug${s.estado==="resuelto"||s.estado==="descartado"?" cerrada":""}">
    <header class="sug-head"><div class="row" style="gap:4px">${chip(SUG_TIPO,s.tipo)}${chip(SUG_PRI,s.prioridad)}<span class="chip muted">${escH(s.seccion)}</span></div>
      <label class="f">Estado<select data-sug-estado="${s.id}">${Object.entries(SUG_EST).map(([k,[,x]])=>`<option value="${k}"${s.estado===k?" selected":""}>${x}</option>`).join("")}</select></label></header>
    <h3>${escH(s.titulo)}</h3><p class="sug-msg">${escH(s.mensaje)}</p>
    ${s.respuesta?`<div class="sug-resp"><b>Respuesta</b><p>${escH(s.respuesta)}</p></div>`:""}
    <footer class="sug-foot"><span class="note">${escH(s.autor_email||"—")}${mio?" (tú)":""} · ${fechaHora(s.creado_en)}${s.actualizado_en&&s.actualizado_en!==s.creado_en?` · actualizado ${fechaHora(s.actualizado_en)}`:""}</span>
      <div class="row" style="gap:10px"><button class="linkbtn" data-sug-resp="${s.id}">${s.respuesta?"Editar respuesta":"Responder"}</button>${mio?`<button class="linkbtn" data-sug-edit="${s.id}">Editar</button><button class="linkbtn bad" data-sug-del="${s.id}">Eliminar</button>`:""}</div></footer>
  </article>`}).join(""):`<div class="panel empty-state"><p>${DB.sugerencias.length?"Nada coincide con los filtros.":"Aún no hay sugerencias. ¡Escribe la primera con el formulario!"}</p></div>`;
}
function validarSug(f,ids){
  limpiarErrores(f);let ok=true;
  const ti=q(ids.titulo).value.trim(),me=q(ids.mensaje).value.trim();
  if(!ti){marcarError(f,"titulo","Escribe un título breve.");ok=false}else if(ti.length>120){marcarError(f,"titulo","Máximo 120 caracteres.");ok=false}
  if(me.length<10){marcarError(f,"mensaje","Cuéntanos un poco más (mínimo 10 caracteres).");ok=false}else if(me.length>2000){marcarError(f,"mensaje","Máximo 2000 caracteres.");ok=false}
  return ok?{titulo:ti,mensaje:me}:null;
}
async function enviarSugerencia(ev){
  ev.preventDefault();const f=q("#sugForm");const v=validarSug(f,{titulo:"#sugTitulo",mensaje:"#sugMensaje"});if(!v)return;
  const b=q("#sugEnviar");b.disabled=true;
  const {data,error}=await sb.from("sugerencias").insert({...v,tipo:q("#sugTipo").value,seccion:q("#sugSeccion").value,prioridad:q("#sugPrioridad").value,autor_id:DB.user.id,autor_email:DB.user.email}).select().single();
  b.disabled=false;
  if(error){aviso(mensajeError(error));return}
  DB.sugerencias.push(data);f.reset();q("#sugCuenta").textContent="0 / 2000";aviso("¡Gracias! Tu mensaje quedó registrado.");renderSugerencias();renderPanel();avisarCorreo("sugerencia",data.id);
}
let sugEditando=null,sugModo="editar";
function abrirSug(id,modo){
  const s=DB.sugerencias.find(x=>x.id===id);if(!s)return;sugEditando=s;sugModo=modo;
  const f=q("#formSug");limpiarErrores(f);
  q("#dlgSugTitulo").textContent=modo==="responder"?"Responder":"Editar sugerencia";
  q("#fsEditar").hidden=modo!=="editar";q("#fsResponder").hidden=modo!=="responder";
  q("#fsTipo").value=s.tipo;{const fs=q("#fsSeccion");if(s.seccion&&![...fs.options].some(o=>o.value===s.seccion))fs.insertAdjacentHTML("beforeend",`<option>${escH(s.seccion)}</option>`);fs.value=s.seccion}q("#fsPrioridad").value=s.prioridad;q("#fsTitulo").value=s.titulo;q("#fsMensaje").value=s.mensaje;
  q("#fsOriginal").innerHTML=`<b>${escH(s.titulo)}</b><br>${escH(s.mensaje)}`;q("#fsRespuesta").value=s.respuesta||"";q("#fsEstado").value=s.estado==="nuevo"?"en_revision":s.estado;
  q("#dlgSug").showModal();
}
async function guardarSug(ev){
  ev.preventDefault();const f=q("#formSug");const s=sugEditando;if(!s)return;let cambios;
  if(sugModo==="editar"){const v=validarSug(f,{titulo:"#fsTitulo",mensaje:"#fsMensaje"});if(!v)return;cambios={...v,tipo:q("#fsTipo").value,seccion:q("#fsSeccion").value,prioridad:q("#fsPrioridad").value}}
  else{limpiarErrores(f);const r=q("#fsRespuesta").value.trim();if(r.length>2000){marcarError(f,"respuesta","Máximo 2000 caracteres.");return}cambios={respuesta:r,estado:q("#fsEstado").value}}
  const {data,error}=await sb.from("sugerencias").update(cambios).eq("id",s.id).select().single();
  if(error){aviso(mensajeError(error));return}
  DB.sugerencias[DB.sugerencias.indexOf(s)]=data;q("#dlgSug").close();aviso(sugModo==="editar"?"Sugerencia actualizada":"Respuesta guardada");renderSugerencias();renderPanel();
  if(sugModo!=="editar"){if((cambios.respuesta||"")!==(s.respuesta||"")&&cambios.respuesta)avisarCorreo("respuesta",data.id);else if(cambios.estado!==s.estado)avisarCorreo("estado",data.id)}
}
async function estadoSug(id,estado){
  const s=DB.sugerencias.find(x=>x.id===id);if(!s||s.estado===estado)return;
  const {data,error}=await sb.from("sugerencias").update({estado}).eq("id",id).select().single();
  if(error){aviso(mensajeError(error));renderSugerencias();return}
  DB.sugerencias[DB.sugerencias.indexOf(s)]=data;aviso(`Estado: ${SUG_EST[estado][1]}`);renderSugerencias();renderPanel();avisarCorreo("estado",id);
}
async function eliminarSug(id){
  const s=DB.sugerencias.find(x=>x.id===id);if(!s)return;
  if(!await confirmar("Eliminar sugerencia",`Se eliminará «${s.titulo}» con su respuesta. Esta acción no se puede deshacer.`,"Eliminar"))return;
  const {error}=await sb.from("sugerencias").delete().eq("id",id);
  if(error){aviso(mensajeError(error));return}
  DB.sugerencias.splice(DB.sugerencias.indexOf(s),1);aviso("Sugerencia eliminada");renderSugerencias();renderPanel();
}

/* Pestaña «TXT para SUNAT»: archivo de la consulta masiva de validez de comprobantes de SOL
   (una línea por comprobante: RUC emisor | tipo | serie | número | fecha de emisión | importe total,
   hasta 100 comprobantes por archivo) y los resultados de la validación en texto. */
const TXT_TIPOS=/^(01|03|04|07|08)$/;
const TXT_MAX=100;
const SEPARADORES={"|":"Barra vertical  |",";":"Punto y coma  ;",",":"Coma  ,","\t":"Tabulación"};
function sepTxt(){const v=prefs().sepTxt;return v in SEPARADORES?v:"|"}
function lineasTxt(libros,soloPendientes){return lineasTxtLista(libros.flatMap(l=>libroFilas(l)),soloPendientes)}
function lineasTxtLista(lista,soloPendientes){
  const out=[],excl=[],vistos=new Set(),sep=sepTxt();
  for(const f of lista){
    const p=paraSunat(f);let motivo="";
    if(!TXT_TIPOS.test(f.tipo))motivo=f.tipo==="02"||/^R/.test(f.tipo)?"Recibo por honorarios: se valida en la consulta de recibos por honorarios de SUNAT":`${TIPO_CP[f.tipo]||"Tipo "+f.tipo}: no entra en la consulta de validez de comprobantes`;
    else if(p.motivo)motivo=p.motivo;
    if(motivo){excl.push({f,motivo});continue}
    if(soloPendientes&&resultadoDe(f).resultado==="valido")continue;
    const monto=(Math.abs(f.total)/(f.tc>1.2?f.tc:1)).toFixed(2);
    const l=[p.emisor,f.tipo,f.serie,f.numero,f.fecha,monto].join(sep);
    if(vistos.has(l))continue;vistos.add(l);out.push(l);
  }
  return {out,excl};
}
function lineasResultado(libros){
  const sep=sepTxt();
  const filas=[["RUC","TIPO","SERIE","NUMERO","FECHA EMISION","IMPORTE TOTAL","ESTADO COMPROBANTE","ESTADO CONTRIBUYENTE","CONDICION DOMICILIO","RESULTADO","OBSERVACIONES","LIBRO"].join(sep)];
  let conResultado=0;
  for(const libro of libros)for(const f of libroFilas(libro)){
    const r=resultadoDe(f),p=paraSunat(f);if(r.estadoCp!=null||r.estadoRuc)conResultado++;
    filas.push([p.emisor||f.doc,f.tipo,f.serie,f.numero,f.fecha,f.total.toFixed(2),CP_TXT[r.estadoCp]||"",RUC_TXT[r.estadoRuc]||"",DOM_TXT[r.condDomiRuc]||"",
      RES_CHIP[r.resultado][1].toUpperCase(),[r.detalle,...(r.observaciones||[])].filter(Boolean).join(" - ").replace(/[|\t\r\n]/g," "),libro.toUpperCase()].join(sep));
  }
  return {texto:filas.join("\r\n"),conResultado};
}
function renderTxt(){
  const sel=q("#txtLibro").value||"ambos";
  const libros=sel==="ambos"?["ventas","compras"]:[sel];
  const {out,excl}=lineasTxt(libros,q("#txtSoloPend").checked);
  const bloques=[];for(let i=0;i<out.length;i+=TXT_MAX)bloques.push(out.slice(i,i+TXT_MAX));
  VAL.txtBloques=bloques.map(b=>b.join("\r\n"));
  q("#txtSep").value=sepTxt();
  q("#txtResumen").innerHTML=out.length?`<b>${out.length}</b> comprobante(s) en <b>${bloques.length}</b> archivo(s) de hasta ${TXT_MAX} líneas${excl.length?` · ${excl.length} no incluido(s) (ver abajo)`:""}.`:"No hay comprobantes para el TXT con estos filtros.";
  const e=DB.empresas.find(x=>x.ruc===VAL.ruc);
  q("#txtBloques").innerHTML=bloques.map((b,i)=>`<article class="panel file">
    <header><div><div class="fn">Archivo ${i+1} de ${bloques.length}</div><div class="desc">${b.length} comprobante(s) · ${escH(sel==="ambos"?"ventas y compras":sel)}</div></div>
      <div class="row" style="gap:6px"><button class="btn sm" type="button" data-txt-copy="${i}">Copiar</button><button class="btn ghost sm" type="button" data-txt-dl="${i}">Descargar .txt</button></div></header>
    <textarea class="txt-area" readonly rows="${Math.min(12,b.length+1)}" data-txt-area="${i}" aria-label="TXT ${i+1}">${escH(VAL.txtBloques[i])}</textarea>
  </article>`).join("");
  q("#txtExcluidos").hidden=!excl.length;
  q("#txtExcluidosLista").innerHTML=excl.map(({f,motivo})=>`<tr><td>${escH(f.libro)}</td><td class="mono">${escH(f.tipo)} ${escH(f.serie)}-${escH(f.numero)}</td><td class="mono">${escH(f.doc||"—")}</td><td class="wrap">${escH(f.nombre)}</td><td class="wrap note">${escH(motivo)}</td></tr>`).join("");
  const r=lineasResultado(libros);VAL.txtResultado=r.texto;
  q("#txtResultado").value=r.texto;
  q("#txtResultadoNota").textContent=r.conResultado?`${r.conResultado} comprobante(s) con resultado de SUNAT. Pégalo en Excel y usa «Datos → Texto en columnas» con el separador elegido.`:"Aún no hay resultados de la validación: pulsa «Validar con SUNAT» en Ventas o «Validar comprobantes» en Validación de Compras, o carga el TXT en SOL.";
  q("#txtNombreBase").textContent=`CONSULTA_MASIVA_${((e?e.nombre:VAL.ruc)||"EMPRESA").replace(/[^A-Z0-9]+/gi,"_").replace(/^_|_$/g,"")}_${VAL.periodo}`;
}
async function copiarTexto(txt,area){
  try{await navigator.clipboard.writeText(txt);aviso("Copiado: ya puedes pegarlo")}
  catch(e){if(area){area.focus();area.select()}aviso("Texto seleccionado: usa Ctrl+C para copiar")}
}
function descargarTxt(i){
  const base=q("#txtNombreBase").textContent;
  if(i==="res"){descargar(new Blob([VAL.txtResultado+"\r\n"],{type:"text/plain;charset=utf-8"}),base.replace("CONSULTA_MASIVA","RESULTADO_VALIDACION")+".txt");return}
  const n=VAL.txtBloques.length;
  descargar(new Blob([VAL.txtBloques[i]+"\r\n"],{type:"text/plain"}),`${base}${n>1?"_"+(+i+1):""}.txt`);
}

/* ---------- 8e. Comentarios y recomendaciones por empresa y periodo ----------
   Recomendaciones automáticas a partir de lo cargado (PLAME, recibos por honorarios y validación
   SUNAT) y comentarios del equipo guardados por empresa y periodo (tabla notas_periodo). */
const NOTA_TIPO={comentario:["muted","Comentario"],recomendacion:["info","Recomendación"]};
const NOTAS={ruc:"",periodo:"",tab:"periodo"};
function contextoNotas(){
  if(!NOTAS.ruc){const o=ENGINE&&ENGINE.observaciones();NOTAS.ruc=VAL.ruc||(o&&o.ruc)||"";NOTAS.periodo=VAL.periodo||(o&&o.periodo)||""}
  if(!NOTAS.periodo){const d=new Date();d.setMonth(d.getMonth()-1);NOTAS.periodo=`${d.getFullYear()}${p2(d.getMonth()+1)}`}
}
function recomendaciones(ruc,periodo){
  const out=[];const add=(nivel,titulo,texto,detalle)=>out.push({nivel,titulo,texto,detalle:detalle||[]});
  const o=ENGINE?ENGINE.observaciones():null;
  recomendacionesSunat(ruc,periodo,o,add);
  if(o&&o.ruc===ruc&&o.periodo===periodo){
    if(o.criticas.length)add("bad","Observaciones críticas en el PLAME",`Hay ${o.criticas.length} observación(es) crítica(s) en la planilla: corrígelas antes de importar el ZIP al PDT PLAME.`,o.criticas);
    if(o.sinCodigo.length)add("bad","Conceptos sin código PLAME",`${o.sinCodigo.length} columna(s) con montos no se están exportando: asígnales un código en «Archivos TXT» o regístralas como código propio de la empresa.`,o.sinCodigo.map(x=>`${x.h}: S/ ${money(x.t)}`));
    if(o.avisos.length)add("warn","Puntos a revisar en la planilla",`${o.avisos.length} aviso(s) en trabajadores (días que no cuadran, horas extras estimadas, licencias…): revísalos con el cliente.`,o.avisos.slice(0,15));
    if(o.ceses.length)add("info","Ceses del mes",`Confirma la baja en el T-Registro y la liquidación de beneficios (CTS, vacaciones truncas, gratificación trunca) de: ${o.ceses.join(", ")}.`);
    if(o.ingresos.length)add("info","Ingresos del mes",`Verifica el alta en el T-Registro de: ${o.ingresos.join(", ")}.`);
    if(o.rhSinNumero)add("bad","Recibos por honorarios sin número",`${o.rhSinNumero} recibo(s) no tienen número y no se exportan al .4ta: complétalos en «Recibos por honorarios».`);
    if(o.rhSinRetencion.length)add("warn",`Recibos mayores a S/ ${money(paramVig("ret_4ta_umbral",periodo)||1500)} sin retención`,`Verifica si estos prestadores tienen suspensión de 4ta categoría vigente; si no, corresponde retener el ${paramVig("ret_4ta_pct",periodo)||8} %.`,o.rhSinRetencion);
    if(!o.criticas.length&&!o.sinCodigo.length&&!o.rhSinNumero)add("ok","PLAME sin observaciones críticas","La planilla cargada no tiene observaciones críticas: puedes descargar el ZIP e importarlo al PDT PLAME.");
  }
  const usarRC=!!(RC.res&&!RC.res.desdeHistorial&&rcEmpresaRuc()===ruc&&rcPeriodo()===periodo);
  if(usarRC){
    const F=RC.res.filas,s=RC.res.resumen,id=r=>`${rcTipo(r.tipo)} ${r.serie}-${r.numero} · ${r.proveedor||r.ruc}`,con=(...ks)=>F.filter(r=>(r.diag||[]).some(d=>ks.includes(d)));
    const an=con("obs_anulado"),ne=con("obs_noexiste","obs_noautorizado","obs_estado"),bj=con("obs_ruc"),nh=con("obs_domicilio"),fm=F.filter(r=>(r.formato||[]).length);
    if(an.length)add("bad","Compras: comprobantes anulados","Un comprobante anulado no sustenta costo ni crédito fiscal: retíralo del registro o solicita al proveedor el comprobante correcto.",an.map(id));
    if(ne.length)add("bad","Compras: comprobantes que no existen o no son válidos en SUNAT","SUNAT no tiene registro de estos comprobantes: revisa serie, número, fecha e importe; si están bien, pide al proveedor que los informe antes de usarlos.",ne.map(r=>`${id(r)} (${r.estado})`));
    if(bj.length)add("warn","Compras: contribuyentes que no están activos","Verifica el estado del contribuyente a la fecha de emisión antes de sustentar la operación.",bj.map(r=>`${id(r)} (${r.condicion})`));
    if(nh.length)add("warn","Compras: domicilio no habido o no hallado","Verifica la condición del proveedor a la fecha de emisión y de pago; la condición de no habido puede afectar el uso del crédito fiscal. Confírmalo antes de declarar.",nh.map(r=>`${id(r)} (${r.domicilio})`));
    if(fm.length)add("warn","Compras: registro mal digitado",`${fm.length} comprobante(s) con el documento del proveedor, la serie o el número mal registrados: corrígelos en CONCAR antes de declarar.`,fm.slice(0,20).map(r=>`${id(r)}: ${r.formato.map(x=>x.msg).join("; ")}`));
    if(s.dif_importe+s.dif_fecha)add("warn","Compras: diferencias con el validador",`${s.dif_importe+s.dif_fecha} comprobante(s) con importe o fecha distintos a los de SUNAT: revísalos en «Validación de Compras».`);
    const pend=(s.pendiente||0)+(s.no_txt||0)+(s.error||0);
    if(pend)add("info","Compras: validación pendiente",`${pend} comprobante(s) aún no tienen resultado de SUNAT: pulsa «Validar comprobantes» en «Validación de Compras» antes de cerrar el periodo.`);
    if(!an.length&&!ne.length&&!bj.length&&!nh.length&&!fm.length&&!pend&&!(s.dif_importe+s.dif_fecha))add("ok","Compras: todo válido","Los comprobantes de compra están aceptados, con contribuyente activo y habido, y bien registrados.");
  }
  if(VAL.ruc===ruc&&VAL.periodo===periodo){
    for(const libro of usarRC?["ventas"]:["ventas","compras"]){
      const fs=VAL.libros[libro];if(!fs.length)continue;
      const malos={anulado:[],noexiste:[],baja:[],nohabido:[],otros:[]};let pend=0,err=0,nv=0;
      for(const f of fs){const r=resultadoDe(f);const id=`${f.tipo} ${f.serie}-${f.numero} · ${f.nombre||f.doc}`;
        if(r.resultado==="pendiente")pend++;else if(r.resultado==="error")err++;else if(r.resultado==="no_validable")nv++;
        else if(r.resultado==="observado"){
          if(String(r.estadoCp)==="2")malos.anulado.push(id);else if(String(r.estadoCp)==="0"||String(r.estadoCp)==="4")malos.noexiste.push(id);
          if(r.estadoRuc&&r.estadoRuc!=="00")malos.baja.push(`${id} (${RUC_TXT[r.estadoRuc]||r.estadoRuc})`);
          if(r.condDomiRuc&&r.condDomiRuc!=="00")malos.nohabido.push(`${id} (${DOM_TXT[r.condDomiRuc]||r.condDomiRuc})`);
        }}
      const L=libro==="ventas"?"ventas":"compras";
      if(malos.anulado.length)add("bad",`${L[0].toUpperCase()+L.slice(1)}: comprobantes anulados`,libro==="compras"?"Un comprobante anulado no sustenta costo ni crédito fiscal: retíralo del registro o solicita al proveedor el comprobante correcto.":"Hay ventas registradas que figuran anuladas en SUNAT: retíralas del registro o verifica si se emitió una nota de crédito.",malos.anulado);
      if(malos.noexiste.length)add("bad",`${L[0].toUpperCase()+L.slice(1)}: comprobantes que no existen en SUNAT`,libro==="compras"?"SUNAT no tiene registro de estos comprobantes: revisa serie, número, fecha e importe; si están bien, pide al proveedor que los informe antes de usarlos.":"Revisa serie, número, fecha e importe; si están bien, verifica que el comprobante se haya enviado a SUNAT.",malos.noexiste);
      if(malos.baja.length)add("warn",`${L[0].toUpperCase()+L.slice(1)}: contribuyentes que no están activos`,"Verifica el estado del contribuyente a la fecha de emisión antes de sustentar la operación.",malos.baja);
      if(malos.nohabido.length)add("warn",`${L[0].toUpperCase()+L.slice(1)}: domicilio no habido o no hallado`,"Verifica la condición del proveedor a la fecha de emisión y de pago; la condición de no habido puede afectar el uso del crédito fiscal. Confírmalo antes de declarar.",malos.nohabido);
      if(pend||err)add("info",`${L[0].toUpperCase()+L.slice(1)}: validación pendiente`,`${pend+err} comprobante(s) aún no tienen resultado de SUNAT${err?` (${err} con error de consulta)`:""}: valídalos o usa el TXT de consulta masiva antes de cerrar el periodo.`);
      if(nv)add("info",`${L[0].toUpperCase()+L.slice(1)}: comprobantes no validables`,`${nv} comprobante(s) (tickets, recibos de servicios públicos, sin RUC, etc.) no se validan en esta consulta: revísalos manualmente.`);
      if(!pend&&!err&&!malos.anulado.length&&!malos.noexiste.length&&!malos.baja.length&&!malos.nohabido.length)add("ok",`${L[0].toUpperCase()+L.slice(1)}: todo válido`,`Los ${fs.length-nv} comprobantes validables están aceptados, con contribuyente activo y habido.`);
    }
  }
  const x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===periodo);
  if(x&&x.estado==="generado")add("info","PLAME generado pero no declarado","El ZIP de este periodo ya se descargó: cuando lo declares, márcalo como «Declarado» en el Historial o en el Panel.");
  return out;
}
function renderNotas(){
  if(!DB.user)return;
  contextoNotas();
  const se=q("#notaEmpresa");se.innerHTML=`<option value="">Elige la empresa</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)} · ${e.ruc}</option>`).join("");se.value=NOTAS.ruc;
  q("#notaPeriodo").value=NOTAS.periodo?`${NOTAS.periodo.slice(0,4)}-${NOTAS.periodo.slice(4)}`:"";
  q("#notasV4").hidden=DB.v4;q("#notaGuardar").disabled=!DB.v4||!NOTAS.ruc;
  const e=DB.empresas.find(x=>x.ruc===NOTAS.ruc);
  q("#notasTitulo").innerHTML=e?`${marca(e)} ${escH(e.nombre)} · ${escH(perLabel(NOTAS.periodo))}`:"Comentarios y sugerencias";
  /* recomendaciones automáticas */
  const recs=NOTAS.ruc?recomendaciones(NOTAS.ruc,NOTAS.periodo):[];
  const cargado=(VAL.ruc===NOTAS.ruc&&VAL.periodo===NOTAS.periodo)||(()=>{const o=ENGINE&&ENGINE.observaciones();return o&&o.ruc===NOTAS.ruc&&o.periodo===NOTAS.periodo})();
  NOTAS.recs=recs;
  q("#recLista").innerHTML=!NOTAS.ruc?`<p class="note">Elige una empresa y un periodo.</p>`:!cargado&&!recs.length?`<p class="note">Carga la liquidación de este periodo en «Liquidación y PLAME», o sus registros en «Validación de Ventas» o «Validación de Compras», para ver recomendaciones automáticas.</p>`:recs.map((r,i)=>`<div class="rec rec-${r.nivel}">
    <div class="rec-head"><b>${escH(r.titulo)}</b>${DB.v4?`<button class="linkbtn" type="button" data-rec-guardar="${i}">Guardar como recomendación</button>`:""}</div>
    <p>${escH(r.texto)}</p>${r.detalle.length?`<details><summary>${r.detalle.length} detalle(s)</summary><ul>${r.detalle.slice(0,40).map(d=>`<li>${escH(d)}</li>`).join("")}${r.detalle.length>40?`<li>… y ${r.detalle.length-40} más</li>`:""}</ul></details>`:""}</div>`).join("")||`<p class="note">Sin recomendaciones para este periodo.</p>`;
  /* comentarios guardados */
  const fe=q("#notaFiltro").value,todos=q("#notaTodos").checked;
  const l=DB.notas.filter(n=>n.ruc_empresa===NOTAS.ruc&&(todos||n.periodo===NOTAS.periodo)&&(!fe||n.estado===fe)).sort((a,b)=>b.periodo.localeCompare(a.periodo)||String(b.creado_en).localeCompare(String(a.creado_en)));
  const pend=DB.notas.filter(n=>n.ruc_empresa===NOTAS.ruc&&n.estado==="pendiente").length;
  q("#notaConteo").textContent=NOTAS.ruc?`${l.length} nota(s) · ${pend} pendiente(s) en esta empresa`:"";
  q("#notaLista").innerHTML=l.length?l.map(n=>{const mio=n.autor_id===DB.user.id;const [c,t]=NOTA_TIPO[n.tipo]||NOTA_TIPO.comentario;return `<article class="panel nota${n.estado==="atendido"?" cerrada":""}">
    <div class="row" style="justify-content:space-between;gap:8px"><div class="row" style="gap:4px"><span class="chip ${c}">${t}</span><span class="chip muted">${escH(perLabel(n.periodo))}</span>${n.estado==="atendido"?'<span class="chip ok">Atendido</span>':'<span class="chip warn">Pendiente</span>'}</div>
      <label class="check" style="font-size:.8rem"><input type="checkbox" data-nota-estado="${n.id}"${n.estado==="atendido"?" checked":""}>Atendido</label></div>
    <p class="sug-msg">${escH(n.texto)}</p>
    <div class="sug-foot"><span class="note">${escH(n.autor_email||"—")}${mio?" (tú)":""} · ${fechaHora(n.creado_en)}</span>${mio?`<div class="row" style="gap:10px"><button class="linkbtn" type="button" data-nota-edit="${n.id}">Editar</button><button class="linkbtn bad" type="button" data-nota-del="${n.id}">Eliminar</button></div>`:""}</div>
  </article>`}).join(""):`<p class="note">${NOTAS.ruc?"Aún no hay comentarios para este periodo.":""}</p>`;
}
let notaEditando=null;
async function guardarNota(ev){
  ev.preventDefault();const f=q("#notaForm");limpiarErrores(f);
  const texto=q("#notaTexto").value.trim();
  if(!NOTAS.ruc){aviso("Elige la empresa");return}
  if(texto.length<5){marcarError(f,"texto","Escribe el comentario (mínimo 5 caracteres).");return}
  if(texto.length>2000){marcarError(f,"texto","Máximo 2000 caracteres.");return}
  const b=q("#notaGuardar");b.disabled=true;
  const res=notaEditando
    ?await sb.from("notas_periodo").update({texto,tipo:q("#notaTipo").value}).eq("id",notaEditando.id).select().single()
    :await sb.from("notas_periodo").insert({ruc_empresa:NOTAS.ruc,periodo:NOTAS.periodo,tipo:q("#notaTipo").value,texto,autor_id:DB.user.id,autor_email:DB.user.email}).select().single();
  b.disabled=false;
  if(res.error){aviso(mensajeError(res.error));return}
  const i=DB.notas.findIndex(x=>x.id===res.data.id);if(i>=0)DB.notas[i]=res.data;else{DB.notas.push(res.data);avisarCorreo("comentario",res.data.id)}
  aviso(notaEditando?"Comentario actualizado":"Comentario guardado");notaEditando=null;f.reset();q("#notaGuardar").textContent="Guardar";renderNotas();renderPanel();
}
async function guardarRecomendacion(i){
  const r=(NOTAS.recs||[])[i];if(!r||!NOTAS.ruc)return;
  const texto=`${r.titulo}: ${r.texto}${r.detalle.length?"\n• "+r.detalle.slice(0,15).join("\n• "):""}`.slice(0,2000);
  const {data,error}=await sb.from("notas_periodo").insert({ruc_empresa:NOTAS.ruc,periodo:NOTAS.periodo,tipo:"recomendacion",texto,autor_id:DB.user.id,autor_email:DB.user.email}).select().single();
  if(error){aviso(mensajeError(error));return}
  DB.notas.push(data);aviso("Recomendación guardada para el periodo");renderNotas();renderPanel();avisarCorreo("comentario",data.id);
}
async function estadoNota(id,atendido){
  const n=DB.notas.find(x=>x.id===id);if(!n)return;
  const {data,error}=await sb.from("notas_periodo").update({estado:atendido?"atendido":"pendiente"}).eq("id",id).select().single();
  if(error){aviso(mensajeError(error));renderNotas();return}
  DB.notas[DB.notas.indexOf(n)]=data;renderNotas();renderPanel();
}
function editarNota(id){
  const n=DB.notas.find(x=>x.id===id);if(!n)return;notaEditando=n;
  q("#notaTipo").value=n.tipo;q("#notaTexto").value=n.texto;q("#notaGuardar").textContent="Guardar cambios";q("#notaTexto").focus();
}
async function eliminarNota(id){
  const n=DB.notas.find(x=>x.id===id);if(!n)return;
  if(!await confirmar("Eliminar comentario","Se eliminará este comentario. Esta acción no se puede deshacer.","Eliminar"))return;
  const {error}=await sb.from("notas_periodo").delete().eq("id",id);
  if(error){aviso(mensajeError(error));return}
  DB.notas.splice(DB.notas.indexOf(n),1);aviso("Comentario eliminado");renderNotas();renderPanel();
}

/* ---------- 8h. Versión 8: tablas SUNAT, barra común de empresa y periodo, flujo del mes y vencimientos ----------
   Las tablas SUNAT (valores con vigencia, cronograma y códigos) se leen de Supabase (actualización v6).
   Si aún no se ejecutó el SQL v6, se usan los valores incluidos aquí (REF_BASE). */
const REF_BASE={"parametros":[{"clave":"uit","valor":5350,"descripcion":"Unidad Impositiva Tributaria","vigente_desde":"2025-01-01","vigente_hasta":"2025-12-31","base_legal":"D.S. 260-2024-EF"},{"clave":"uit","valor":5500,"descripcion":"Unidad Impositiva Tributaria","vigente_desde":"2026-01-01","vigente_hasta":null,"base_legal":"D.S. 301-2025-EF"},{"clave":"rmv","valor":1130,"descripcion":"Remuneración Mínima Vital","vigente_desde":"2025-01-01","vigente_hasta":"2026-09-30","base_legal":"D.S. 006-2024-TR"},{"clave":"rmv","valor":1230,"descripcion":"Remuneración Mínima Vital","vigente_desde":"2026-10-01","vigente_hasta":null,"base_legal":"D.S. 015-2026-TR (1.er tramo; el 2.º tramo a S/ 1,300 se fijará por nuevo D.S. en 2027)"},{"clave":"asig_familiar_pct","valor":10,"descripcion":"Asignación familiar (% de la RMV)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"Ley 25129"},{"clave":"ret_4ta_pct","valor":8,"descripcion":"Retención de 4ta categoría (%)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"Ley del Impuesto a la Renta, art. 74"},{"clave":"ret_4ta_umbral","valor":1500,"descripcion":"Monto del recibo desde el que se retiene la 4ta (más de S/)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"SUNAT · retenciones de 4ta categoría"},{"clave":"susp_4ta_anual","valor":48125,"descripcion":"Suspensión de 4ta: ingresos anuales proyectados hasta","vigente_desde":"2026-01-01","vigente_hasta":"2026-12-31","base_legal":"R.S. 390-2025/SUNAT"},{"clave":"susp_4ta_mensual","valor":4010,"descripcion":"Excepción de pagos a cuenta de 4ta: ingresos del mes hasta","vigente_desde":"2026-01-01","vigente_hasta":"2026-12-31","base_legal":"R.S. 390-2025/SUNAT"},{"clave":"essalud_pct","valor":9,"descripcion":"Aporte a EsSalud del empleador (%)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"Ley 26790"},{"clave":"onp_pct","valor":13,"descripcion":"Aporte al SNP - ONP del trabajador (%)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"D.L. 19990"},{"clave":"igv_pct","valor":18,"descripcion":"IGV + IPM (%)","vigente_desde":"2011-03-01","vigente_hasta":null,"base_legal":"Ley del IGV (16 % + 2 % IPM)"},{"clave":"deduccion_5ta_uit","valor":7,"descripcion":"Deducción anual de 5ta categoría (UIT)","vigente_desde":"2000-01-01","vigente_hasta":null,"base_legal":"Ley del Impuesto a la Renta, art. 46"}],"cronograma":[{"periodo":"202601","grupo":"0","fecha":"2026-02-16"},{"periodo":"202601","grupo":"1","fecha":"2026-02-17"},{"periodo":"202601","grupo":"2-3","fecha":"2026-02-18"},{"periodo":"202601","grupo":"4-5","fecha":"2026-02-19"},{"periodo":"202601","grupo":"6-7","fecha":"2026-02-20"},{"periodo":"202601","grupo":"8-9","fecha":"2026-02-23"},{"periodo":"202601","grupo":"BC","fecha":"2026-02-24"},{"periodo":"202602","grupo":"0","fecha":"2026-03-16"},{"periodo":"202602","grupo":"1","fecha":"2026-03-17"},{"periodo":"202602","grupo":"2-3","fecha":"2026-03-18"},{"periodo":"202602","grupo":"4-5","fecha":"2026-03-19"},{"periodo":"202602","grupo":"6-7","fecha":"2026-03-20"},{"periodo":"202602","grupo":"8-9","fecha":"2026-03-23"},{"periodo":"202602","grupo":"BC","fecha":"2026-03-24"},{"periodo":"202603","grupo":"0","fecha":"2026-04-17"},{"periodo":"202603","grupo":"1","fecha":"2026-04-20"},{"periodo":"202603","grupo":"2-3","fecha":"2026-04-21"},{"periodo":"202603","grupo":"4-5","fecha":"2026-04-22"},{"periodo":"202603","grupo":"6-7","fecha":"2026-04-23"},{"periodo":"202603","grupo":"8-9","fecha":"2026-04-24"},{"periodo":"202603","grupo":"BC","fecha":"2026-04-27"},{"periodo":"202604","grupo":"0","fecha":"2026-05-18"},{"periodo":"202604","grupo":"1","fecha":"2026-05-19"},{"periodo":"202604","grupo":"2-3","fecha":"2026-05-20"},{"periodo":"202604","grupo":"4-5","fecha":"2026-05-21"},{"periodo":"202604","grupo":"6-7","fecha":"2026-05-22"},{"periodo":"202604","grupo":"8-9","fecha":"2026-05-25"},{"periodo":"202604","grupo":"BC","fecha":"2026-05-26"},{"periodo":"202605","grupo":"0","fecha":"2026-06-15"},{"periodo":"202605","grupo":"1","fecha":"2026-06-16"},{"periodo":"202605","grupo":"2-3","fecha":"2026-06-17"},{"periodo":"202605","grupo":"4-5","fecha":"2026-06-18"},{"periodo":"202605","grupo":"6-7","fecha":"2026-06-19"},{"periodo":"202605","grupo":"8-9","fecha":"2026-06-22"},{"periodo":"202605","grupo":"BC","fecha":"2026-06-23"},{"periodo":"202606","grupo":"0","fecha":"2026-07-15"},{"periodo":"202606","grupo":"1","fecha":"2026-07-16"},{"periodo":"202606","grupo":"2-3","fecha":"2026-07-17"},{"periodo":"202606","grupo":"4-5","fecha":"2026-07-20"},{"periodo":"202606","grupo":"6-7","fecha":"2026-07-21"},{"periodo":"202606","grupo":"8-9","fecha":"2026-07-22"},{"periodo":"202606","grupo":"BC","fecha":"2026-07-24"},{"periodo":"202607","grupo":"0","fecha":"2026-08-18"},{"periodo":"202607","grupo":"1","fecha":"2026-08-19"},{"periodo":"202607","grupo":"2-3","fecha":"2026-08-20"},{"periodo":"202607","grupo":"4-5","fecha":"2026-08-21"},{"periodo":"202607","grupo":"6-7","fecha":"2026-08-24"},{"periodo":"202607","grupo":"8-9","fecha":"2026-08-25"},{"periodo":"202607","grupo":"BC","fecha":"2026-08-26"},{"periodo":"202608","grupo":"0","fecha":"2026-09-15"},{"periodo":"202608","grupo":"1","fecha":"2026-09-16"},{"periodo":"202608","grupo":"2-3","fecha":"2026-09-17"},{"periodo":"202608","grupo":"4-5","fecha":"2026-09-18"},{"periodo":"202608","grupo":"6-7","fecha":"2026-09-19"},{"periodo":"202608","grupo":"8-9","fecha":"2026-09-22"},{"periodo":"202608","grupo":"BC","fecha":"2026-09-23"},{"periodo":"202609","grupo":"0","fecha":"2026-10-16"},{"periodo":"202609","grupo":"1","fecha":"2026-10-19"},{"periodo":"202609","grupo":"2-3","fecha":"2026-10-20"},{"periodo":"202609","grupo":"4-5","fecha":"2026-10-21"},{"periodo":"202609","grupo":"6-7","fecha":"2026-10-22"},{"periodo":"202609","grupo":"8-9","fecha":"2026-10-23"},{"periodo":"202609","grupo":"BC","fecha":"2026-10-26"},{"periodo":"202610","grupo":"0","fecha":"2026-11-16"},{"periodo":"202610","grupo":"1","fecha":"2026-11-17"},{"periodo":"202610","grupo":"2-3","fecha":"2026-11-18"},{"periodo":"202610","grupo":"4-5","fecha":"2026-11-19"},{"periodo":"202610","grupo":"6-7","fecha":"2026-11-20"},{"periodo":"202610","grupo":"8-9","fecha":"2026-11-23"},{"periodo":"202610","grupo":"BC","fecha":"2026-11-24"},{"periodo":"202611","grupo":"0","fecha":"2026-12-17"},{"periodo":"202611","grupo":"1","fecha":"2026-12-18"},{"periodo":"202611","grupo":"2-3","fecha":"2026-12-21"},{"periodo":"202611","grupo":"4-5","fecha":"2026-12-22"},{"periodo":"202611","grupo":"6-7","fecha":"2026-12-23"},{"periodo":"202611","grupo":"8-9","fecha":"2026-12-24"},{"periodo":"202611","grupo":"BC","fecha":"2026-12-28"},{"periodo":"202612","grupo":"0","fecha":"2027-01-18"},{"periodo":"202612","grupo":"1","fecha":"2027-01-19"},{"periodo":"202612","grupo":"2-3","fecha":"2027-01-20"},{"periodo":"202612","grupo":"4-5","fecha":"2027-01-21"},{"periodo":"202612","grupo":"6-7","fecha":"2027-01-22"},{"periodo":"202612","grupo":"8-9","fecha":"2027-01-25"},{"periodo":"202612","grupo":"BC","fecha":"2027-01-26"}],"codigos":[{"tabla":"estado_cp","codigo":"0","descripcion":"No existe","nivel":"error","accion":"Revisar serie, número, fecha e importe; pedir al emisor que lo informe a SUNAT"},{"tabla":"estado_cp","codigo":"1","descripcion":"Aceptado","nivel":"ok","accion":"Comprobante válido"},{"tabla":"estado_cp","codigo":"2","descripcion":"Anulado","nivel":"error","accion":"No usar para costo ni crédito fiscal"},{"tabla":"estado_cp","codigo":"3","descripcion":"Autorizado","nivel":"ok","accion":"Comprobante físico autorizado por imprenta: válido"},{"tabla":"estado_cp","codigo":"4","descripcion":"No autorizado","nivel":"error","accion":"No válido: pedir un comprobante correcto"},{"tabla":"estado_ruc","codigo":"00","descripcion":"Activo","nivel":"ok","accion":"Sin acción"},{"tabla":"estado_ruc","codigo":"01","descripcion":"Baja provisional","nivel":"alerta","accion":"Revisar la fecha de la baja frente a la fecha de emisión"},{"tabla":"estado_ruc","codigo":"02","descripcion":"Baja provisional de oficio","nivel":"error","accion":"Confirmar con el proveedor antes de usar el comprobante"},{"tabla":"estado_ruc","codigo":"03","descripcion":"Suspensión temporal","nivel":"alerta","accion":"Revisar si emitió durante la suspensión"},{"tabla":"estado_ruc","codigo":"10","descripcion":"Baja definitiva","nivel":"error","accion":"No debería emitir comprobantes: revisar el caso"},{"tabla":"estado_ruc","codigo":"11","descripcion":"Baja de oficio","nivel":"error","accion":"No debería emitir comprobantes: revisar el caso"},{"tabla":"estado_ruc","codigo":"22","descripcion":"Inhabilitado - venta única","nivel":"error","accion":"Revisar el caso con el área contable"},{"tabla":"cond_domicilio","codigo":"00","descripcion":"Habido","nivel":"ok","accion":"Sin acción"},{"tabla":"cond_domicilio","codigo":"09","descripcion":"Pendiente","nivel":"alerta","accion":"Volver a consultar"},{"tabla":"cond_domicilio","codigo":"11","descripcion":"Por verificar","nivel":"alerta","accion":"Volver a consultar"},{"tabla":"cond_domicilio","codigo":"12","descripcion":"No habido","nivel":"error","accion":"Riesgo: revisar antes de usar el crédito fiscal"},{"tabla":"cond_domicilio","codigo":"20","descripcion":"No hallado","nivel":"error","accion":"Riesgo: revisar antes de usar el crédito fiscal"},{"tabla":"tipo_cp_consulta","codigo":"01","descripcion":"Factura","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"03","descripcion":"Boleta de venta","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"04","descripcion":"Liquidación de compra","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"07","descripcion":"Nota de crédito","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"08","descripcion":"Nota de débito","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"R1","descripcion":"Recibo por honorarios","nivel":"info","accion":""},{"tabla":"tipo_cp_consulta","codigo":"R7","descripcion":"Nota de crédito de recibos","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"00","descripcion":"Otros","nivel":"info","accion":"Se revisa manualmente"},{"tabla":"tipo_cp_registro","codigo":"01","descripcion":"Factura","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"02","descripcion":"Recibo por honorarios","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"03","descripcion":"Boleta de venta","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"07","descripcion":"Nota de crédito","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"08","descripcion":"Nota de débito","nivel":"info","accion":""},{"tabla":"tipo_cp_registro","codigo":"12","descripcion":"Ticket o cinta de máquina registradora","nivel":"info","accion":"No se valida en la consulta integrada"},{"tabla":"tipo_cp_registro","codigo":"14","descripcion":"Recibo de servicios públicos","nivel":"info","accion":"No se valida en la consulta integrada"},{"tabla":"tipo_cp_registro","codigo":"50","descripcion":"DUA (importación)","nivel":"info","accion":"No se valida en la consulta integrada"},{"tabla":"tipo_cp_registro","codigo":"91","descripcion":"Comprobante de no domiciliado","nivel":"info","accion":"No se valida en la consulta integrada"},{"tabla":"tipo_doc_plame","codigo":"01","descripcion":"DNI","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"04","descripcion":"Carné de extranjería","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"07","descripcion":"Pasaporte","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"09","descripcion":"Carné de solicitante de refugio","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"22","descripcion":"Carné de identidad RR.EE.","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"23","descripcion":"Carné PTP","nivel":"info","accion":""},{"tabla":"tipo_doc_plame","codigo":"24","descripcion":"Documento de identidad extranjero","nivel":"info","accion":""},{"tabla":"tipo_doc_registro","codigo":"0","descripcion":"Doc. tributario no domiciliado sin RUC","nivel":"info","accion":""},{"tabla":"tipo_doc_registro","codigo":"1","descripcion":"DNI","nivel":"info","accion":""},{"tabla":"tipo_doc_registro","codigo":"4","descripcion":"Carné de extranjería","nivel":"info","accion":""},{"tabla":"tipo_doc_registro","codigo":"6","descripcion":"RUC","nivel":"info","accion":""},{"tabla":"tipo_doc_registro","codigo":"7","descripcion":"Pasaporte","nivel":"info","accion":""}]};
const REF={parametros:REF_BASE.parametros.slice(),cronograma:REF_BASE.cronograma.slice(),codigos:REF_BASE.codigos.slice()};
const GRUPOS_RUC=[["0","0"],["1","1"],["2-3","2 y 3"],["4-5","4 y 5"],["6-7","6 y 7"],["8-9","8 y 9"],["BC","Buenos contrib."]];
const PARAM_FMT={uit:"soles",rmv:"soles",asig_familiar_pct:"pct",ret_4ta_pct:"pct",ret_4ta_umbral:"soles",susp_4ta_anual:"soles",susp_4ta_mensual:"soles",essalud_pct:"pct",onp_pct:"pct",igv_pct:"pct",deduccion_5ta_uit:"uit"};
const MES_CORTO=["ene","feb","mar","abr","may","jun","jul","ago","set","oct","nov","dic"];
const DIA_CORTO=["dom","lun","mar","mié","jue","vie","sáb"];
const hoyISO=()=>{if(window.__hoy)return window.__hoy;const d=new Date();return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`};
const diasHasta=iso=>{const [a,b,c]=iso.split("-").map(Number),[x,y,z]=hoyISO().split("-").map(Number);return Math.round((Date.UTC(a,b-1,c)-Date.UTC(x,y-1,z))/864e5)};
const fechaCorta=iso=>{if(!iso)return "—";const [y,m,d]=iso.split("-").map(Number);return `${d} ${MES_CORTO[m-1]}${y!==+hoyISO().slice(0,4)?" "+y:""}`};
const fechaLarga=iso=>{if(!iso)return "—";const [y,m,d]=iso.split("-").map(Number);return `${DIA_CORTO[new Date(y,m-1,d).getDay()]} ${d} de ${MESES_UI[m-1].toLowerCase()} de ${y}`};
const periodoAnterior=()=>{const [y,m]=hoyISO().split("-").map(Number);const d=new Date(y,m-2,1);return `${d.getFullYear()}${p2(d.getMonth()+1)}`};
const isoDePeriodo=per=>`${per.slice(0,4)}-${per.slice(4,6)}-01`;
const mesInput=per=>per?`${per.slice(0,4)}-${per.slice(4)}`:"";
const grupoRuc=ruc=>{const d=+String(ruc||"").slice(-1);return !/^\d{11}$/.test(String(ruc||""))?"":d===0?"0":d===1?"1":d<=3?"2-3":d<=5?"4-5":d<=7?"6-7":"8-9"};
const nombreGrupo=g=>(GRUPOS_RUC.find(x=>x[0]===g)||[g,g])[1];

/* Valor vigente de un parámetro en un periodo (primer día del periodo) */
function paramVig(clave,periodo){
  const f=periodo&&/^\d{6}$/.test(periodo)?isoDePeriodo(periodo):hoyISO();
  const c=REF.parametros.filter(p=>p.clave===clave&&p.vigente_desde<=f&&(!p.vigente_hasta||p.vigente_hasta>=f)).sort((a,b)=>b.vigente_desde.localeCompare(a.vigente_desde))[0];
  return c?+c.valor:null;
}
function paramFila(clave,periodo){const f=periodo?isoDePeriodo(periodo):hoyISO();return REF.parametros.filter(p=>p.clave===clave&&p.vigente_desde<=f&&(!p.vigente_hasta||p.vigente_hasta>=f)).sort((a,b)=>b.vigente_desde.localeCompare(a.vigente_desde))[0]||null}
function fmtParam(clave,v){if(v==null)return "—";const t=PARAM_FMT[clave];return t==="pct"?`${+v} %`:t==="uit"?`${+v} UIT`:`S/ ${money(+v)}`}
function vencimiento(ruc,periodo){const g=grupoRuc(ruc);if(!g||!periodo)return null;const r=REF.cronograma.find(c=>c.periodo===periodo&&c.grupo===g);return r?r.fecha:null}
function codigoRef(tabla,codigo){return REF.codigos.find(c=>c.tabla===tabla&&String(c.codigo)===String(codigo))||null}

/* ---- Flujo del mes: 5 pasos por empresa y periodo ---- */
const FLUJO={filas:[],marcados:new Set()};
const PASOS=[[1,"Liquidación","exportar"],[2,"Ventas SUNAT","sunat"],[3,"Compras","compras"],[4,"PLAME","exportar"],[5,"Declarado","historial"]];
const PASO_TXT={pendiente:"pendiente",alertas:"con alertas",listo:"listo",vencido:"vencido"};
const problemasCompras=s=>s?["dif_importe","dif_fecha","no_txt","solo_txt","duplicado","observado","incompleto"].reduce((t,k)=>t+(+s[k]||0),0):0;
function pasosDe(ruc,periodo){
  const fila=n=>FLUJO.filas.find(x=>x.ruc_empresa===ruc&&x.periodo===periodo&&+x.paso===n);
  const x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===periodo);
  const vc=(RC.historial||[]).filter(h=>h.ruc_empresa===ruc&&h.periodo===periodo).sort((a,b)=>String(b.creado_en).localeCompare(String(a.creado_en)))[0];
  const f1=fila(1),f2=fila(2);const ven=vencimiento(ruc,periodo);
  const out=[
    f1?{estado:f1.estado,detalle:f1.detalle}:(x||vc||f2)?{estado:"listo",detalle:"Hay pasos posteriores registrados"}:{estado:"pendiente",detalle:""},
    f2?{estado:f2.estado,detalle:f2.detalle}:{estado:"pendiente",detalle:"Sin validación de ventas registrada"},
    vc?{estado:problemasCompras(vc.resumen)?"alertas":"listo",detalle:`${(vc.resumen||{}).coincide||0} de ${(vc.resumen||{}).excel||0} coinciden · ${fechaHora(vc.creado_en)}`}:{estado:"pendiente",detalle:"Sin validación de compras guardada"},
    x?{estado:x.estado==="observado"?"alertas":"listo",detalle:`ZIP ${x.archivo||"registrado"}`}:{estado:"pendiente",detalle:"ZIP aún no generado"},
    x&&x.estado==="declarado"?{estado:"listo",detalle:"Marcado como declarado"}:ven&&diasHasta(ven)<0?{estado:"vencido",detalle:`Venció el ${fechaLarga(ven)}`}:{estado:"pendiente",detalle:ven?`Vence el ${fechaLarga(ven)}`:"Sin fecha en el cronograma"},
  ];
  return out.map((p,i)=>({n:i+1,titulo:PASOS[i][1],sec:PASOS[i][2],...p}));
}
function htmlPasos(ruc,periodo,boton){
  return pasosDe(ruc,periodo).map(p=>{const t=`${p.n} · ${p.titulo}: ${PASO_TXT[p.estado]}${p.detalle?" — "+p.detalle:""}`;
    return boton?`<button type="button" class="paso p-${p.estado}" data-paso-ir="${p.sec}" data-paso-ruc="${ruc}" title="${escH(t)}" aria-label="${escH(t)}">${p.n}</button>`
      :`<span class="paso p-${p.estado}" title="${escH(t)}">${p.n}</span>`}).join("");
}
const avance=(ruc,periodo)=>pasosDe(ruc,periodo).filter(p=>p.estado==="listo").length;
async function marcarPaso(ruc,periodo,paso,estado,detalle){
  if(!DB.v6||!/^\d{11}$/.test(String(ruc||""))||!/^\d{6}$/.test(String(periodo||""))||!DB.empresas.some(e=>e.ruc===ruc))return;
  const k=`${ruc}|${periodo}|${paso}|${estado}|${detalle}`;if(FLUJO.marcados.has(k))return;FLUJO.marcados.add(k);
  const fila={ruc_empresa:ruc,periodo,paso,estado,detalle:String(detalle||"").slice(0,300),usuario_email:DB.user.email||""};
  const {error}=await sb.from("flujo_mensual").upsert(fila,{onConflict:"ruc_empresa,periodo,paso"});
  if(error){FLUJO.marcados.delete(k);return}
  const i=FLUJO.filas.findIndex(x=>x.ruc_empresa===ruc&&x.periodo===periodo&&+x.paso===paso);
  if(i>=0)FLUJO.filas[i]={...FLUJO.filas[i],...fila};else FLUJO.filas.push(fila);
  renderCtx();renderVencimientos();
}
function marcarVentasValidadas(){
  if(!VAL.ruc||!VAL.periodo||!VAL.libros.ventas.length)return;
  const c=contarSunat("ventas");const malos=c.observado+c.error+c.pendiente;
  marcarPaso(VAL.ruc,VAL.periodo,2,malos?"alertas":"listo",`${c.valido} válido(s) · ${c.observado} observado(s) · ${c.pendiente+c.error} pendiente(s) · ${c.no_validable} no validable(s)`);
}

/* ---- Barra común: empresa y periodo ---- */
const CTX={ruc:"",periodo:"",listo:false,sec:"panel"};
function ctxIniciar(){
  const c=prefs().ctx||{};const existe=r=>DB.empresas.some(e=>e.ruc===r);
  CTX.ruc=existe(c.ruc)?c.ruc:existe(prefs().ruc)?prefs().ruc:((DB.empresas.find(e=>e.activa)||{}).ruc||"");
  CTX.periodo=/^\d{6}$/.test(c.periodo||"")?c.periodo:periodoAnterior();CTX.listo=true;
  aplicarCtx("inicio");renderCtx();
}
function ctxDesde(parcial,origen){
  if(!CTX.listo)return;
  const n={ruc:CTX.ruc,periodo:CTX.periodo};
  if(parcial.ruc&&DB.empresas.some(e=>e.ruc===parcial.ruc))n.ruc=parcial.ruc;
  if(parcial.periodo&&/^\d{6}$/.test(parcial.periodo))n.periodo=parcial.periodo;
  if(n.ruc===CTX.ruc&&n.periodo===CTX.periodo){renderCtx();return}
  CTX.ruc=n.ruc;CTX.periodo=n.periodo;setPref("ctx",{ruc:CTX.ruc,periodo:CTX.periodo});
  aplicarCtx(origen);renderCtx();
}
function aplicarCtx(origen){
  /* Exportar: solo cambia de empresa si no hay una liquidación cargada (para no mezclar datos) */
  if(ENGINE&&CTX.ruc&&!["exportar","archivo"].includes(origen)){const es=ENGINE.estado();if(!es.cargado&&es.ruc!==CTX.ruc)ENGINE.abrirEmpresa(CTX.ruc)}
  /* Validación SUNAT: sigue la barra mientras no haya registros cargados */
  if(!["sunat","archivo"].includes(origen)&&!(VAL.libros.ventas.length+VAL.libros.compras.length)&&(VAL.ruc!==CTX.ruc||VAL.periodo!==CTX.periodo)){
    VAL.ruc=CTX.ruc;VAL.periodo=CTX.periodo;if(DB.user&&VAL.ruc)cargarResultadosGuardados().then(renderSunat);
  }
  if(origen!=="notas"){NOTAS.ruc=CTX.ruc;NOTAS.periodo=CTX.periodo}
  if(origen!=="panel"&&CTX.periodo){q("#dashMes").value=String(+CTX.periodo.slice(4));q("#dashAnio").value=CTX.periodo.slice(0,4)}
  if(DB.user){renderSunat();renderNotas();renderPanel();renderEmpresas()}
}
/* Lo cargado en la sección visible, si es de otra empresa o periodo que la barra */
function cargadoEnSeccion(sec){
  if(sec==="exportar"&&ENGINE){const es=ENGINE.estado();return es.cargado?{ruc:es.ruc,periodo:es.periodo,que:"la liquidación cargada"}:null}
  if(sec==="sunat"&&VAL.libros.ventas.length+VAL.libros.compras.length)return {ruc:VAL.ruc,periodo:VAL.periodo,que:"los registros cargados"};
  if(sec==="compras"&&RC.excel)return {ruc:RC.excel.ruc,periodo:RC.excel.periodo,que:"el Registro de Compras cargado"};
  return null;
}
function renderCtx(){
  const bar=q("#ctxBar");if(!bar||!DB.user||!CTX.listo)return;
  bar.hidden=["config","sugerencias","consulta"].includes(CTX.sec)||(CTX.sec==="notas"&&NOTAS.tab==="pagina");
  const se=q("#ctxEmpresa");const lista=DB.empresas.filter(e=>e.activa||e.ruc===CTX.ruc).slice().sort((a,b)=>a.nombre.localeCompare(b.nombre));
  se.innerHTML=(CTX.ruc?"":`<option value="">Elige la empresa</option>`)+lista.map(e=>`<option value="${e.ruc}">${escH(e.nombre)}</option>`).join("");se.value=CTX.ruc;
  const e=DB.empresas.find(x=>x.ruc===CTX.ruc);bar.style.setProperty("--c",e?colorDe(e):"var(--accent)");
  {const lg=q("#ctxLogo");if(lg){lg.innerHTML=e?marca(e,true):"";lg.hidden=!e}}
  q("#ctxPeriodo").value=mesInput(CTX.periodo);
  const ven=vencimiento(CTX.ruc,CTX.periodo),vb=q("#ctxVence");
  if(!CTX.ruc){vb.textContent="—";vb.className=""}
  else if(!ven){vb.textContent="Sin cronograma";vb.className="";vb.title="No hay fechas de vencimiento para este periodo en Tablas SUNAT"}
  else{const x=DB.exportaciones.find(z=>z.ruc===CTX.ruc&&z.periodo===CTX.periodo);const d=diasHasta(ven);
    vb.innerHTML=`${fechaCorta(ven)} <small>· RUC termina en ${CTX.ruc.slice(-1)}</small>`;vb.className=x&&x.estado==="declarado"?"v-ok":d<0?"v-bad":d<=3?"v-bad":d<=7?"v-warn":"v-ok";
    vb.title=`${fechaLarga(ven)} · ${x&&x.estado==="declarado"?"declarado":d<0?`venció hace ${-d} día(s)`:d===0?"vence hoy":`faltan ${d} día(s)`}`}
  q("#ctxPasos").innerHTML=CTX.ruc?htmlPasos(CTX.ruc,CTX.periodo,true):'<span class="note">Elige una empresa</span>';
  let av=q("#ctxAviso");if(!av){av=document.createElement("div");av.id="ctxAviso";av.className="ctx-aviso";bar.appendChild(av)}
  const c=cargadoEnSeccion(CTX.sec);
  if(c&&c.ruc&&(c.ruc!==CTX.ruc||(c.periodo&&c.periodo!==CTX.periodo))){
    const ce=DB.empresas.find(x=>x.ruc===c.ruc);
    av.hidden=false;av.innerHTML=`En esta sección, ${c.que} ${c.que.includes("registros")?"son":"es"} de <b>${escH(ce?ce.nombre:"RUC "+c.ruc)}</b>${c.periodo?` · ${escH(perLabel(c.periodo))}`:""}. ${ce?`<button type="button" class="linkbtn" id="ctxUsarCargado">Usar en la barra</button>`:""}`;
    av.dataset.ruc=c.ruc;av.dataset.periodo=c.periodo||"";
  }else{av.hidden=true;av.innerHTML=""}
}

/* ---- Panel: próximos vencimientos ---- */
let vencTodos=false;
function semaforo(ven,declarado){
  if(declarado)return ["ok","Declarado"];if(!ven)return ["muted","Sin fecha"];
  const d=diasHasta(ven);return d<0?["bad",`Venció hace ${-d} día${-d===1?"":"s"}`]:d===0?["bad","Vence hoy"]:d===1?["bad","Mañana"]:d<=3?["bad",`${d} días`]:d<=7?["warn",`${d} días`]:["ok",`${d} días`];
}
function renderVencimientos(){
  if(!DB.user||!q("#dashVencTabla"))return;
  const per=periodoPanel();
  const filas=DB.empresas.filter(e=>e.activa).map(e=>{const ven=vencimiento(e.ruc,per);const x=DB.exportaciones.find(z=>z.ruc===e.ruc&&z.periodo===per);const dec=!!(x&&x.estado==="declarado");return {e,ven,dec,av:avance(e.ruc,per)}})
    .sort((a,b)=>(a.dec-b.dec)||String(a.ven||"9").localeCompare(String(b.ven||"9"))||(a.av-b.av)||a.e.nombre.localeCompare(b.e.nombre));
  const pend=filas.filter(f=>!f.dec);
  q("#dashVencNote").textContent=`${perLabel(per)} · ${pend.length} de ${filas.length} empresa(s) por declarar${REF.cronograma.some(c=>c.periodo===per)?"":" · este periodo no tiene fechas en Tablas SUNAT"}`;
  const vis=vencTodos?filas:filas.slice(0,8);
  q("#dashVencTabla").innerHTML=vis.length?vis.map(({e,ven,dec})=>{const [cl,tx]=semaforo(ven,dec);const c=colorDe(e);return `<tr class="emp-row" style="--c:${c}">
    <td class="wrap"><div class="emp-cell">${punto(c)}<div><b>${escH(e.nombre)}</b><div class="note mono">${e.ruc}</div></div></div></td>
    <td class="num mono">${e.ruc.slice(-1)}</td><td>${ven?escH(fechaLarga(ven)):"—"}</td>
    <td><span class="chip ${cl} sem-chip"><i class="sem ${cl}"></i>${tx}</span></td>
    <td><div class="pasos">${htmlPasos(e.ruc,per,true)}</div></td>
    <td><button class="linkbtn" type="button" data-ctx-ir="${e.ruc}">Trabajar</button></td></tr>`}).join(""):`<tr class="empty-row"><td colspan="6">No hay empresas activas.</td></tr>`;
  const mas=q("#dashVencMas");mas.hidden=filas.length<=8;mas.textContent=vencTodos?"Ver menos":`Ver las ${filas.length} empresas`;
  /* alerta: 3 días o menos (o vencidas) sin declarar */
  const urg=pend.filter(f=>f.ven&&diasHasta(f.ven)<=3);
  const al=q("#dashAlertaVenc");al.hidden=!urg.length;
  if(urg.length)al.innerHTML=`<b>${urg.length} empresa(s) vencidas o por vencer en 3 días o menos (${escH(perLabel(per))}):</b> ${urg.map(f=>`${escH(f.e.nombre)} (${escH(semaforo(f.ven,false)[1].toLowerCase())})`).join(", ")}.`;
}

/* ---- Empresas: dígito y vencimiento ---- */
function celdasVence(e){
  const per=CTX.periodo||periodoAnterior();const ven=vencimiento(e.ruc,per);
  const x=DB.exportaciones.find(z=>z.ruc===e.ruc&&z.periodo===per);const [cl,tx]=semaforo(ven,!!(x&&x.estado==="declarado"));
  return `<td class="num mono">${/^\d{11}$/.test(e.ruc)?e.ruc.slice(-1):"—"}</td><td>${ven?`${escH(fechaCorta(ven))} <span class="chip ${cl} sem-chip" title="${escH(tx)}"><i class="sem ${cl}"></i></span>`:'<span class="note">—</span>'}</td>`;
}

/* ---- Tablas SUNAT (sección de consulta) ---- */
const REFV={tab:"cronograma",anio:"",ruc:""};
function aniosCronograma(){return [...new Set(REF.cronograma.map(c=>c.periodo.slice(0,4)))].sort()}
function renderConsulta(){
  if(!DB.user)return;
  q("#refV6").hidden=DB.v6;
  qa("#refTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ref===REFV.tab)));
  for(const [id,t] of [["#refCronograma","cronograma"],["#refCodigos","codigos"],["#refTipos","tipos"],["#refValores","valores"]])q(id).hidden=REFV.tab!==t;
  if(REFV.tab==="cronograma")renderCronograma();
  if(REFV.tab==="codigos")q("#refCodigosTablas").innerHTML=[["estado_cp","Estado del comprobante"],["estado_ruc","Estado del contribuyente"],["cond_domicilio","Condición del domicilio"]].map(([t,ti])=>tablaCodigos(t,ti,true)).join("");
  if(REFV.tab==="tipos")q("#refTiposTablas").innerHTML=tablaCodigos("tipo_cp_consulta","Consulta integrada (tipos que valida)",false)+tablaCodigos("tipo_cp_registro","Registro de compras (más usados)",false)
    +`<div class="ref-col">${tablaCodigos("tipo_doc_plame","Documento del trabajador (PLAME)",false)}${tablaCodigos("tipo_doc_registro","Documento en registros de ventas y compras",false)}</div>`;
  if(REFV.tab==="valores")renderValores();
}
function tablaCodigos(tabla,titulo,accion){
  const l=REF.codigos.filter(c=>c.tabla===tabla).sort((a,b)=>String(a.codigo).localeCompare(String(b.codigo),undefined,{numeric:true}));
  const cl={ok:"ok",alerta:"warn",error:"bad",info:""};
  return `<section class="panel card ref-tabla"><h2>${escH(titulo)}</h2><div class="scroll"><table><thead><tr><th>Código</th><th>${accion?"Significado":"Descripción"}</th>${accion?"<th>Qué hacer</th>":l.some(c=>c.accion)?"<th>Nota</th>":""}</tr></thead><tbody>
    ${l.map(c=>`<tr class="${accion?"niv-"+c.nivel:""}"><td class="mono"><b>${escH(c.codigo)}</b></td><td>${accion&&cl[c.nivel]?`<span class="chip ${cl[c.nivel]}">${escH(c.descripcion)}</span>`:escH(c.descripcion)}</td>${accion||l.some(x=>x.accion)?`<td class="wrap">${escH(c.accion||"")}</td>`:""}</tr>`).join("")}</tbody></table></div></section>`;
}
function renderCronograma(){
  const anios=aniosCronograma();
  if(!REFV.anio||!anios.includes(REFV.anio))REFV.anio=anios.includes(hoyISO().slice(0,4))?hoyISO().slice(0,4):anios[anios.length-1]||hoyISO().slice(0,4);
  const sa=q("#refAnio");sa.innerHTML=anios.map(a=>`<option>${a}</option>`).join("")||`<option>${REFV.anio}</option>`;sa.value=REFV.anio;
  q("#refCronTitulo").textContent=`Cronograma de obligaciones mensuales ${REFV.anio}`;
  const g=grupoRuc(REFV.ruc);
  q("#refCronCab").innerHTML=`<tr><th>Periodo</th>${GRUPOS_RUC.map(([k,t])=>`<th class="num${k===g?" col-sel":""}">${escH(t)}</th>`).join("")}</tr>`;
  const hoy=hoyISO();const mesHoy=hoy.slice(0,7);const sig=(()=>{const [y,m]=hoy.split("-").map(Number);const d=new Date(y,m,1);return `${d.getFullYear()}-${p2(d.getMonth()+1)}`})();
  const filas=[];for(let m=1;m<=12;m++){const per=`${REFV.anio}${p2(m)}`;const r=GRUPOS_RUC.map(([k])=>(REF.cronograma.find(c=>c.periodo===per&&c.grupo===k)||{}).fecha||"");if(r.some(Boolean))filas.push([per,r])}
  q("#refCronTabla").innerHTML=filas.length?filas.map(([per,r])=>{const ahora=r.some(f=>f&&(f.slice(0,7)===mesHoy||f.slice(0,7)===sig));
    return `<tr class="${ahora?"crono-ahora":""}"><td><b>${MESES_UI[+per.slice(4)-1]} ${per.slice(0,4)}</b></td>${r.map((f,i)=>`<td class="num${GRUPOS_RUC[i][0]===g?" col-sel":""}${f&&f<hoy?" pasado":""}">${f?escH(fechaCorta(f)):"—"}</td>`).join("")}</tr>`}).join("")
    :`<tr class="empty-row"><td colspan="8">No hay fechas cargadas para ${REFV.anio}. La administradora las agrega en Configuración → Parámetros SUNAT.</td></tr>`;
  const res=q("#refRucRes");
  if(REFV.ruc&&!g){res.hidden=false;res.textContent="Escribe los 11 dígitos del RUC."}
  else if(g){const e=DB.empresas.find(x=>x.ruc===REFV.ruc);const prox=REF.cronograma.filter(c=>c.grupo===g&&c.fecha>=hoy).sort((a,b)=>a.fecha.localeCompare(b.fecha))[0];
    res.hidden=false;res.innerHTML=`${e?`<b>${escH(e.nombre)}</b> · `:""}RUC ${escH(REFV.ruc)} termina en <b>${REFV.ruc.slice(-1)}</b>: columna «${escH(nombreGrupo(g))}».${prox?` Próximo vencimiento: periodo <b>${escH(perLabel(prox.periodo).toLowerCase())}</b>, el <b>${escH(fechaLarga(prox.fecha))}</b> (${diasHasta(prox.fecha)===0?"hoy":`en ${diasHasta(prox.fecha)} día(s)`}).`:""}`}
  else res.hidden=true;
  /* empresas por grupo */
  q("#refGrupos").innerHTML=GRUPOS_RUC.filter(([k])=>k!=="BC").map(([k,t])=>{const es=DB.empresas.filter(e=>e.activa&&grupoRuc(e.ruc)===k).sort((a,b)=>a.nombre.localeCompare(b.nombre));
    const prox=REF.cronograma.filter(c=>c.grupo===k&&c.fecha>=hoy).sort((a,b)=>a.fecha.localeCompare(b.fecha))[0];
    return `<div class="ref-grupo"><div class="ref-grupo-h"><b>Termina en ${escH(t)}</b><span class="note">${prox?`próximo: ${escH(fechaCorta(prox.fecha))}`:""}</span></div>${es.length?es.map(e=>`<span class="chip muted emp-chip">${marca(e)}${escH(e.nombre)}</span>`).join(""):'<span class="note">Sin empresas</span>'}</div>`}).join("");
}
function renderValores(){
  const per=/^\d{6}$/.test(REFV.per||"")?REFV.per:(CTX.periodo||periodoAnterior());REFV.per=per;
  q("#refValPer").value=mesInput(per);
  q("#refValNota").textContent=`Valores que la página usa para ${perLabel(per).toLowerCase()}`;
  const claves=[...new Set(REF.parametros.map(p=>p.clave))];
  const orden=Object.keys(PARAM_FMT);claves.sort((a,b)=>(orden.indexOf(a)+1||99)-(orden.indexOf(b)+1||99));
  q("#refValTabla").innerHTML=claves.map(k=>{const f=paramFila(k,per);return `<tr><td>${escH((REF.parametros.find(p=>p.clave===k)||{}).descripcion||k)}</td><td class="num"><b>${f?escH(fmtParam(k,f.valor)):"—"}</b></td>
    <td class="note wrap">${f?(f.vigente_desde<="2000-12-31"&&!f.vigente_hasta?"vigente":`desde ${escH(fechaLarga(f.vigente_desde).replace(/^\S+ /,""))}${f.vigente_hasta?` hasta ${escH(fechaLarga(f.vigente_hasta).replace(/^\S+ /,""))}`:""}`):"sin valor para este periodo"}</td></tr>`}).join("");
  const uit=paramVig("uit",per),ded=paramVig("deduccion_5ta_uit",per)||7;
  q("#refQuintaTitulo").textContent=`Renta de 5ta categoría ${per.slice(0,4)}`;
  const T=[[0,5,8],[5,20,14],[20,35,17],[35,45,20],[45,null,30]];
  q("#refQuintaTabla").innerHTML=uit?T.map(([a,b,t])=>`<tr><td>${b==null?`Más de ${a} UIT`:a?`Más de ${a} hasta ${b} UIT`:`Hasta ${b} UIT`}</td><td class="mono">${b==null?`más de S/ ${money(a*uit)}`:`hasta S/ ${money(b*uit)}`}</td><td class="num"><b>${t} %</b></td></tr>`).join(""):`<tr class="empty-row"><td colspan="3">Falta la UIT de ${per.slice(0,4)}.</td></tr>`;
  q("#refQuintaNota").textContent=uit?`UIT ${per.slice(0,4)}: S/ ${money(uit)}. Deducción fija: ${ded} UIT = S/ ${money(ded*uit)} al año, más hasta 3 UIT por gastos sustentados. Tramos de la Ley del Impuesto a la Renta, art. 53.`:"";
  q("#refHistTabla").innerHTML=REF.parametros.slice().sort((a,b)=>(orden.indexOf(a.clave)+1||99)-(orden.indexOf(b.clave)+1||99)||b.vigente_desde.localeCompare(a.vigente_desde)).map(p=>`<tr><td>${escH(p.descripcion||p.clave)}</td><td class="num">${escH(fmtParam(p.clave,p.valor))}</td><td class="mono">${escH(p.vigente_desde)}</td><td class="mono">${escH(p.vigente_hasta||"vigente")}</td><td class="note wrap">${escH(p.base_legal||"")}</td></tr>`).join("");
}

/* ---- Configuración: parámetros SUNAT (solo administradoras) ---- */
function renderParametros(){
  if(!DB.user)return;
  const admin=DB.v6&&DB.admin;
  q("#paramNota").textContent=!DB.v6?"Ejecuta supabase_actualizacion_v6.sql en Supabase para guardar y actualizar estos valores.":admin?"Eres administradora: los cambios se aplican a todo el equipo.":"Valores que usa todo el equipo.";
  q("#paramAdmin").hidden=!admin;q("#paramSoloLectura").hidden=!DB.v6||admin;
  if(!admin)return;
  const orden=Object.keys(PARAM_FMT);
  q("#paramTabla").innerHTML=REF.parametros.slice().sort((a,b)=>(orden.indexOf(a.clave)+1||99)-(orden.indexOf(b.clave)+1||99)||b.vigente_desde.localeCompare(a.vigente_desde)).map(p=>`<tr data-param="${p.id}">
    <td class="wrap">${escH(p.descripcion||p.clave)}<div class="note mono">${escH(p.clave)}</div></td>
    <td class="num"><input type="number" step="0.01" min="0" value="${escH(p.valor)}" data-pf="valor" style="width:7.5em"></td>
    <td class="mono">${escH(p.vigente_desde)}</td>
    <td><input type="date" value="${escH(p.vigente_hasta||"")}" data-pf="vigente_hasta"></td>
    <td><input type="text" value="${escH(p.base_legal||"")}" data-pf="base_legal" style="width:12em"></td>
    <td><div class="row" style="gap:8px;flex-wrap:nowrap"><button class="linkbtn" type="button" data-param-guardar="${p.id}">Guardar</button><button class="linkbtn bad" type="button" data-param-quitar="${p.id}">Quitar</button></div></td></tr>`).join("");
  const claves=[...new Set(REF.parametros.map(p=>p.clave))].sort((a,b)=>(orden.indexOf(a)+1||99)-(orden.indexOf(b)+1||99));
  const pc=q("#pnClave"),v=pc.value;pc.innerHTML=claves.map(k=>`<option value="${k}">${escH((REF.parametros.find(p=>p.clave===k)||{}).descripcion||k)}</option>`).join("");if(claves.includes(v))pc.value=v;
  if(!q("#pcAnio").value)q("#pcAnio").value=String(Math.max(+hoyISO().slice(0,4),...aniosCronograma().map(Number)));
  renderCronoEditor();
}
function renderCronoEditor(){
  const a=q("#pcAnio").value;if(!/^\d{4}$/.test(a))return;
  q("#pcCab").innerHTML=`<tr><th>Periodo</th>${GRUPOS_RUC.map(([,t])=>`<th>${escH(t)}</th>`).join("")}</tr>`;
  q("#pcTabla").innerHTML=Array.from({length:12},(_,i)=>{const per=`${a}${p2(i+1)}`;return `<tr><td><b>${MESES_UI[i]} ${a}</b></td>${GRUPOS_RUC.map(([k])=>`<td><input type="date" data-pc="${per}|${k}" value="${escH((REF.cronograma.find(c=>c.periodo===per&&c.grupo===k)||{}).fecha||"")}"></td>`).join("")}</tr>`}).join("");
}
async function guardarParametro(id){
  const tr=q(`tr[data-param="${id}"]`);const p=REF.parametros.find(x=>String(x.id)===String(id));if(!tr||!p)return;
  const valor=+tr.querySelector('[data-pf="valor"]').value,hasta=tr.querySelector('[data-pf="vigente_hasta"]').value||null,base=tr.querySelector('[data-pf="base_legal"]').value.trim();
  if(!(valor>=0)){aviso("Escribe un valor válido");return}
  if(hasta&&hasta<p.vigente_desde){aviso("La fecha «hasta» no puede ser anterior a «desde»");return}
  const {data,error}=await sb.from("sunat_parametros").update({valor,vigente_hasta:hasta,base_legal:base}).eq("id",id).select();
  if(error){aviso(mensajeError(error));return}
  if(!data||!data.length){aviso("No se guardó: solo las administradoras pueden cambiar los parámetros");return}
  Object.assign(p,data[0]);aviso("Valor guardado");refrescarV8();
}
async function quitarParametro(id){
  const p=REF.parametros.find(x=>String(x.id)===String(id));if(!p)return;
  if(!await confirmar("Quitar valor",`Se quitará «${p.descripcion||p.clave}» = ${fmtParam(p.clave,p.valor)} (desde ${p.vigente_desde}). Esta acción no se puede deshacer.`,"Quitar"))return;
  const {data,error}=await sb.from("sunat_parametros").delete().eq("id",id).select();
  if(error){aviso(mensajeError(error));return}
  if(!data||!data.length){aviso("No se quitó: solo las administradoras pueden cambiar los parámetros");return}
  REF.parametros.splice(REF.parametros.indexOf(p),1);aviso("Valor quitado");refrescarV8();
}
async function agregarParametro(ev){
  ev.preventDefault();
  const clave=q("#pnClave").value,valor=+q("#pnValor").value,desde=q("#pnDesde").value,base=q("#pnBase").value.trim();
  if(!clave||!(q("#pnValor").value!==""&&valor>=0)||!/^\d{4}-\d{2}-\d{2}$/.test(desde)){aviso("Completa el concepto, el valor y la fecha «desde»");return}
  if(REF.parametros.some(p=>p.clave===clave&&p.vigente_desde===desde)){aviso("Ya hay un valor de ese concepto desde esa fecha: cámbialo en la tabla");return}
  const desc=(REF.parametros.find(p=>p.clave===clave)||{}).descripcion||clave;
  /* el valor anterior sin fecha de término se cierra el día previo */
  const ant=REF.parametros.filter(p=>p.clave===clave&&p.vigente_desde<desde&&(!p.vigente_hasta||p.vigente_hasta>=desde));
  const [y,m,d]=desde.split("-").map(Number);const prev=new Date(Date.UTC(y,m-1,d-1)).toISOString().slice(0,10);
  const {data,error}=await sb.from("sunat_parametros").insert({clave,valor,descripcion:desc,vigente_desde:desde,base_legal:base}).select();
  if(error){aviso(mensajeError(error));return}
  if(!data||!data.length){aviso("No se guardó: solo las administradoras pueden cambiar los parámetros");return}
  REF.parametros.push(data[0]);
  for(const a of ant){const r=await sb.from("sunat_parametros").update({vigente_hasta:prev}).eq("id",a.id).select();if(!r.error&&r.data&&r.data[0])Object.assign(a,r.data[0])}
  q("#paramForm").reset();aviso(`${desc}: ${fmtParam(clave,valor)} desde ${desde}`);refrescarV8();
}
async function guardarCronograma(){
  const filas=qa("[data-pc]").map(i=>{const [periodo,grupo]=i.dataset.pc.split("|");return {periodo,grupo,fecha:i.value}}).filter(x=>x.fecha);
  if(!filas.length){aviso("Escribe al menos una fecha");return}
  const malos=filas.filter(x=>{const [y,m]=[+x.periodo.slice(0,4),+x.periodo.slice(4)];const lim=`${m===12?y+1:y}-${p2(m===12?1:m+1)}-01`;return x.fecha<lim});
  if(malos.length&&!await confirmar("Revisar fechas",`${malos.length} fecha(s) caen dentro del mismo mes del periodo (lo normal es que venzan el mes siguiente). ¿Guardar de todos modos?`,"Guardar"))return;
  const b=q("#pcGuardar");b.disabled=true;
  const {data,error}=await sb.from("sunat_cronograma").upsert(filas,{onConflict:"periodo,grupo"}).select();
  b.disabled=false;
  if(error){aviso(mensajeError(error));return}
  if(!data||!data.length){aviso("No se guardó: solo las administradoras pueden cambiar el cronograma");return}
  for(const f of data){const i=REF.cronograma.findIndex(c=>c.periodo===f.periodo&&c.grupo===f.grupo);if(i>=0)REF.cronograma[i]=f;else REF.cronograma.push(f)}
  aviso(`Cronograma guardado: ${data.length} fecha(s)`);refrescarV8();
}

/* ---- Recomendaciones que salen de las tablas SUNAT ---- */
function recomendacionesSunat(ruc,periodo,o,add){
  const ven=vencimiento(ruc,periodo);const x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===periodo);
  if(ven&&!(x&&x.estado==="declarado")){const d=diasHasta(ven);
    if(d<0&&d>=-60)add("bad","Plazo vencido",`El periodo venció el ${fechaLarga(ven)} (RUC terminado en ${ruc.slice(-1)}). Si ya se declaró, márcalo como «Declarado» en el Historial.`);
    else if(d>=0&&d<=7)add(d<=3?"bad":"warn","Vencimiento cercano",`Vence el ${fechaLarga(ven)} (${d===0?"hoy":`en ${d} día${d===1?"":"s"}`}), según el cronograma SUNAT para RUC terminado en ${ruc.slice(-1)}.`)}
  if(!o||o.ruc!==ruc||o.periodo!==periodo||!o.trab)return;
  const rmv=paramVig("rmv",periodo),pct=paramVig("asig_familiar_pct",periodo);
  if(rmv){
    const bajos=o.trab.filter(t=>!t.cc&&t.sueldo>0&&t.jornadaProm>=4&&t.sueldo<rmv-0.005);
    if(bajos.length)add("warn","Remuneración menor a la RMV",`La RMV vigente en ${perLabel(periodo).toLowerCase()} es S/ ${money(rmv)}. Revisa si estos trabajadores tienen jornada completa (con jornada de menos de 4 horas diarias puede ser proporcional).`,bajos.map(t=>`${t.nombre}: S/ ${money(t.sueldo)}`));
    if(pct){const esp=Math.round(rmv*pct)/100;const dif=o.trab.filter(t=>t.asig>0&&Math.abs(t.asig-esp)>0.5);
      if(dif.length)add("warn","Asignación familiar distinta al 10 % de la RMV",`En ${perLabel(periodo).toLowerCase()} corresponde S/ ${money(esp)} (${pct} % de S/ ${money(rmv)}). Si se pagó proporcional por días, puedes ignorar este aviso.`,dif.map(t=>`${t.nombre}: S/ ${money(t.asig)}`))}
  }
}

/* ---- Validación SUNAT: panel lateral de detalle ---- */
function abrirCpe(i){
  const it=(VAL.vista||[])[i];if(!it)return;const {f,r,p}=it;
  const [cl,tx]=RES_CHIP[r.resultado];
  q("#dlgCpeEyebrow").textContent=`${VAL.tab==="ventas"?"Venta":"Compra"} · ${f.corr||"fila "+f.fila}`;
  q("#dlgCpeTitulo").textContent=`${f.tipo} ${f.serie}-${f.numero}`;
  const est=(tabla,cod,mapa,etq)=>{const c=cod==null||cod===""?null:codigoRef(tabla,cod);const okv={estado_cp:["1","3"],estado_ruc:["00"],cond_domicilio:["00"]}[tabla];
    return `<tr><th>${etq}</th><td>${cod==null||cod===""?'<span class="note">sin consultar</span>':`<span class="chip ${okv.includes(String(cod))?"ok":"bad"}">${escH(mapa[cod]||cod)}</span> <span class="note mono">código ${escH(cod)}</span>${c&&c.accion&&!okv.includes(String(cod))?`<div class="note">${escH(c.accion)}</div>`:""}`}</td></tr>`};
  const diags=diagnosticos(r).filter(k=>r.resultado!=="valido");
  q("#dlgCpeCuerpo").innerHTML=`<div class="row" style="gap:6px"><span class="chip ${cl}">${tx}</span>${r.validadoEn?`<span class="note">consultado ${escH(fechaHora(r.validadoEn))}</span>`:""}</div>
    <table class="kv-tbl"><tbody>
      <tr><th>Tipo</th><td>${escH(f.tipo)} · ${escH(TIPO_CP[f.tipo]||"otro")}</td></tr>
      <tr><th>Emisión</th><td class="mono">${escH(f.fecha||"—")}</td></tr>
      <tr><th>${VAL.tab==="ventas"?"Cliente":"Proveedor"}</th><td>${escH(f.nombre||"—")}<div class="note mono">${escH(f.docOrig||f.doc||"")}</div></td></tr>
      <tr><th>RUC emisor</th><td class="mono">${escH(p.emisor||"—")}</td></tr>
      <tr><th>Importe</th><td class="mono">${money(f.total)}${p.convertido?` <span class="note">T.C. ${escH(f.tc)}</span>`:""}</td></tr>
      ${est("estado_cp",r.estadoCp,CP_TXT,"Estado del comprobante")}${est("estado_ruc",r.estadoRuc,RUC_TXT,"Estado del contribuyente")}${est("cond_domicilio",r.condDomiRuc,DOM_TXT,"Condición del domicilio")}
    </tbody></table>
    ${diags.map(k=>{const D=DIAG_INFO[k];return `<article class="alerta alerta-${D.nivel}"><div class="alerta-head"><b>${escH(D.titulo)}</b></div><p>${escH(D.porque)}</p><p class="note"><b>Qué hacer:</b> ${escH(D.accion)}</p></article>`}).join("")}
    ${r.detalle&&r.resultado!=="valido"?`<p class="note"><b>Detalle:</b> ${escH(r.detalle)}</p>`:""}
    ${(r.observaciones||[]).length?`<p class="note"><b>Observaciones de SUNAT:</b> ${escH(r.observaciones.join(" · "))}</p>`:""}${cpeDetalleExtra(f,r,i)}`;
  q("#dlgCpe").showModal();
}

/* ---- Carga desde Supabase y refresco general ---- */
async function cargarV8(){
  try{
    const [pa,cr,co,fl,ad]=await Promise.all([traerTodo("sunat_parametros","*","id"),traerTodo("sunat_cronograma","*","periodo"),traerTodo("sunat_codigos","*","tabla"),traerTodo("flujo_mensual","*","periodo"),
      sb.from("administradores").select("usuario_id").eq("usuario_id",DB.user.id)]);
    if(ad.error)throw ad.error;
    const fecha=v=>v?String(v).slice(0,10):null;
    REF.parametros=pa.length?pa.map(p=>({...p,valor:+p.valor,vigente_desde:fecha(p.vigente_desde),vigente_hasta:fecha(p.vigente_hasta)})):REF_BASE.parametros.slice();
    REF.cronograma=cr.length?cr.map(c=>({...c,fecha:fecha(c.fecha)})):REF_BASE.cronograma.slice();
    REF.codigos=co.length?co:REF_BASE.codigos.slice();
    FLUJO.filas=fl;DB.admin=(ad.data||[]).length>0;DB.v6=true;
  }catch(err){
    if(/does not exist|schema cache|Could not find the table|relation/i.test(String(err&&err.message))){DB.v6=false;DB.admin=false}else throw err;
  }
}
function refrescarV8(){renderCtx();renderVencimientos();renderEmpresas();renderConsulta();renderParametros();renderNotas()}
function enlazarV8(){
  q("#ctxEmpresa").addEventListener("change",e=>ctxDesde({ruc:e.target.value},"barra"));
  q("#ctxPeriodo").addEventListener("change",e=>{const v=e.target.value;if(/^\d{4}-\d{2}$/.test(v))ctxDesde({periodo:v.replace("-","")},"barra")});
  q("#ctxBar").addEventListener("click",e=>{if(e.target.closest("#ctxUsarCargado")){const a=q("#ctxAviso");ctxDesde({ruc:a.dataset.ruc,periodo:a.dataset.periodo},CTX.sec)}});
  q("#sunatEmpresa").addEventListener("change",()=>ctxDesde({ruc:VAL.ruc,periodo:VAL.periodo},"sunat"));
  q("#sunatPeriodo").addEventListener("change",()=>ctxDesde({ruc:VAL.ruc,periodo:VAL.periodo},"sunat"));
  q("#notaEmpresa").addEventListener("change",()=>ctxDesde({ruc:NOTAS.ruc,periodo:NOTAS.periodo},"notas"));
  q("#notaPeriodo").addEventListener("change",()=>ctxDesde({ruc:NOTAS.ruc,periodo:NOTAS.periodo},"notas"));
  ["#dashMes","#dashAnio"].forEach(s=>q(s).addEventListener("change",()=>{ctxDesde({periodo:periodoPanel()},"panel");renderVencimientos()}));
  q("#dashVencMas").addEventListener("click",()=>{vencTodos=!vencTodos;renderVencimientos()});
  q("#refTabs").addEventListener("click",e=>{const b=e.target.closest("button[data-ref]");if(b){REFV.tab=b.dataset.ref;renderConsulta()}});
  q("#refAnio").addEventListener("change",e=>{REFV.anio=e.target.value;renderCronograma()});
  q("#refRuc").addEventListener("input",e=>{e.target.value=e.target.value.replace(/\D/g,"").slice(0,11);REFV.ruc=e.target.value;renderCronograma()});
  q("#refValPer").addEventListener("change",e=>{if(/^\d{4}-\d{2}$/.test(e.target.value)){REFV.per=e.target.value.replace("-","");renderValores()}});
  q("#paramForm").addEventListener("submit",agregarParametro);
  q("#pcCargar").addEventListener("click",renderCronoEditor);
  q("#pcGuardar").addEventListener("click",guardarCronograma);
  document.addEventListener("click",e=>{
    const pi=e.target.closest("[data-paso-ir]");if(pi){if(pi.dataset.pasoRuc&&pi.dataset.pasoRuc!==CTX.ruc)ctxDesde({ruc:pi.dataset.pasoRuc,periodo:periodoPanel()},"panel");irA(pi.dataset.pasoIr);return}
    const ci=e.target.closest("[data-ctx-ir]");if(ci){ctxDesde({ruc:ci.dataset.ctxIr,periodo:periodoPanel()},"panel");irA(ENGINE&&ENGINE.estado().cargado?"sunat":"exportar");return}
    const pg=e.target.closest("[data-param-guardar]");if(pg){guardarParametro(pg.dataset.paramGuardar);return}
    const pq=e.target.closest("[data-param-quitar]");if(pq){quitarParametro(pq.dataset.paramQuitar);return}
    const cp=e.target.closest("[data-cpe]");if(cp&&!e.target.closest("a")){abrirCpe(+cp.dataset.cpe);return}
  });
  q("#sunatTabla").addEventListener("keydown",e=>{if(e.key==="Enter"){const tr=e.target.closest("tr[data-cpe]");if(tr){e.preventDefault();abrirCpe(+tr.dataset.cpe)}}});
}

/* ---------- 9. Configuración ---------- */
function aplicarTema(){const t=prefs().tema||"auto";if(t==="auto")document.documentElement.removeAttribute("data-theme");else document.documentElement.dataset.theme=t;q("#cfgTema").value=t}
async function copiaSeguridad(){
  try{
    const [emp,cfg,aj,exp]=await Promise.all([traerTodo("empresas","*","ruc"),traerTodo("configuracion_empresa","*","ruc"),traerTodo("ajustes_periodo","*","ruc"),traerTodo("exportaciones","*","id")]);
    const cod=DB.v2?await traerTodo("codigos_plame","*","id"):[];
    const [val,sug]=DB.v3?await Promise.all([traerTodo("validaciones_cpe","*","id"),traerTodo("sugerencias","*","id")]):[[],[]];
    const notas=DB.v4?await traerTodo("notas_periodo","*","id"):[];
    const vcomp=DB.v5?await traerTodo("validaciones_compras","*","id"):[];
    const [spar,scro,scod,flu]=DB.v6?await Promise.all([traerTodo("sunat_parametros","*","id"),traerTodo("sunat_cronograma","*","periodo"),traerTodo("sunat_codigos","*","tabla"),traerTodo("flujo_mensual","*","periodo")]):[[],[],[],[]];
    const [ccta,tcam]=DB.v7?await Promise.all([traerTodo("cuentas_concar","*","id"),traerTodo("tipo_cambio","*","fecha")]):[[],[]];
    const cump=DB.v10?await traerTodo("cumplimiento","*","id"):[];
    const [frc,tcat,ocal]=DB.v11?await Promise.all([traerTodo("fraccionamientos","*","id"),traerTodo("tributos_catalogo","*","id"),traerTodo("obligaciones_calendario","*","id")]):[[],[],[]];
    let hon=[];if(DB.v11&&DB.admin){try{hon=await traerTodo("honorarios","*","id")}catch(e){hon=[]}}
    const [pcta,ccos,tcc,freg]=DB.v9sql?await Promise.all([traerTodo("plan_cuentas","*","id"),traerTodo("centros_costo","*","id"),traerTodo("trabajador_cc","*","id"),traerTodo("formatos_registro","*","id")]):[[],[],[],[]];
    descargar(new Blob([JSON.stringify({generado:new Date().toISOString(),version:APP_VERSION,empresas:emp,configuracion_empresa:cfg,ajustes_periodo:aj,exportaciones:exp,codigos_plame:cod,validaciones_cpe:val,sugerencias:sug,notas_periodo:notas,validaciones_compras:vcomp,sunat_parametros:spar,sunat_cronograma:scro,sunat_codigos:scod,flujo_mensual:flu,cuentas_concar:ccta,tipo_cambio:tcam,plan_cuentas:pcta,centros_costo:ccos,trabajador_cc:tcc,formatos_registro:freg,cumplimiento:cump,fraccionamientos:frc,tributos_catalogo:tcat,obligaciones_calendario:ocal,honorarios:hon},null,2)],{type:"application/json"}),`copia_inorder_plame_${new Date().toISOString().slice(0,10)}.json`);
    aviso("Copia de seguridad descargada");setPref("ultimaCopia",new Date().toISOString());renderMantenimiento();
  }catch(err){aviso(mensajeError(err))}
}
async function cambiarClave(ev){
  ev.preventDefault();const a=q("#pwNew").value,b=q("#pwNew2").value,e=q("#pwErr");e.hidden=true;
  const err=m=>{e.textContent=m;e.hidden=false};
  if(a.length<8)return err("La contraseña debe tener al menos 8 caracteres.");
  if(!/[A-Za-z]/.test(a)||!/\d/.test(a))return err("Usa letras y números.");
  if(a!==b)return err("Las contraseñas no coinciden.");
  const {error}=await sb.auth.updateUser({password:a});
  if(error)return err(/different from the old/i.test(error.message)?"La nueva contraseña debe ser distinta de la actual.":mensajeError(error));
  q("#pwForm").reset();aviso("Contraseña actualizada");
}

/* ---------- 11. Versión 10: inicio con cumplimiento, declaración y pago, IGV Justo, vencimientos, informe del mes ---------- */
const CUMP={filas:new Map()};
const kC=(ruc,per)=>`${ruc}|${per}`;
const nN=v=>+v||0;
function perMas(per,n){let y=+per.slice(0,4),m=+per.slice(4)+n;while(m>12){m-=12;y++}while(m<1){m+=12;y--}return `${y}${p2(m)}`}
async function cargarV10(){
  DB.v10=false;CUMP.filas=new Map();
  try{const filas=await traerTodo("cumplimiento","*","id");DB.v10=true;for(const r of filas)CUMP.filas.set(kC(r.ruc_empresa,r.periodo),r)}
  catch(err){if(esFaltaTabla(err)){DB.v10=false;return}throw err}
}
const cumpDe=(ruc,per)=>CUMP.filas.get(kC(ruc,per))||null;
function pagosDe(c){
  if(!c)return {pagar:0,pagado:0,pend:0,igvPost:0,pendTotal:0};
  const pagar=r2c(nN(c.igv_pagar)+nN(c.renta_pagar)+nN(c.planilla_pagar)),pagado=r2c(nN(c.igv_pagado)+nN(c.renta_pagado)+nN(c.planilla_pagado));
  const igvPost=c.igv_justo?Math.max(0,r2c(nN(c.igv_pagar)-nN(c.igv_pagado))):0;
  const pendTotal=Math.max(0,r2c(pagar-pagado));
  return {pagar,pagado,igvPost,pendTotal,pend:Math.max(0,r2c(pendTotal-igvPost))};
}
function igvJustoVence(ruc,per){const p3=perMas(per,3);return {per:p3,fecha:vencimiento(ruc,p3)}}
const igvJustoTxt=(ruc,per)=>{const v=igvJustoVence(ruc,per);return v.fecha?fechaCorta(v.fecha):`con el vencimiento de ${perLabel(v.per).toLowerCase()}`};
const igvJustoCorto=(ruc,per)=>{const v=igvJustoVence(ruc,per);return v.fecha?`hasta ${fechaCorta(v.fecha)}`:`con vto. de ${MESES_UI[+v.per.slice(4)-1].slice(0,3).toLowerCase()} ${v.per.slice(0,4)}`};
/* Estado del mes (reemplaza los círculos 1 a 5) */
function estadoMes(ruc,per){
  const c=cumpDe(ruc,per),x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===per);
  const ps=pasosDe(ruc,per),P=pagosDe(c);
  const dec=!!(c&&c.pdt_estado==="declarado"),plame=!!(x&&x.estado==="declarado")||!!(c&&c.sin_plame);
  if(dec){
    if(P.pend>0.004)return {k:"pagar",cls:"warn",txt:"Declarado, falta pagar",falta:`Pagar S/ ${money(P.pend)}`};
    if(!plame)return {k:"plame",cls:"warn",txt:"Declarado, falta PLAME",falta:x?"Declarar el PLAME":"Generar y declarar el PLAME"};
    return {k:"cerrado",cls:"ok",txt:"Cerrado",falta:P.igvPost>0.004?`IGV postergado: S/ ${money(P.igvPost)} (${igvJustoTxt(ruc,per)})`:"Listo"};
  }
  if(c&&c.espera)return {k:"espera",cls:"muted",txt:"Esperando al cliente",falta:c.espera_nota||"Información del mes"};
  const ok=p=>p.estado==="listo";
  if(ok(ps[0])&&ok(ps[1])&&ok(ps[2]))return {k:"listo",cls:"warn",txt:"Listo para declarar",falta:"Presentar el PDT 621"};
  if(ps.slice(0,4).some(p=>p.estado!=="pendiente")||c){
    const f=!ok(ps[0])&&ps[0].estado==="pendiente"?"Liquidación del mes":ps[1].estado==="alertas"?"Revisar alertas de ventas":!ok(ps[1])?"Validar ventas":ps[2].estado==="alertas"?"Revisar alertas de compras":"Validar compras";
    return {k:"proceso",cls:"info",txt:"En proceso",falta:f};
  }
  return {k:"espera",cls:"muted",txt:"Esperando al cliente",falta:"Información del mes"};
}
const pillEstado=(st,extra)=>`<span class="chip ${st.cls} est-chip"${extra||""}>${escH(st.txt)}</span>`;
function plazoTxt(ven,dec){
  if(!ven)return ["muted","sin fecha"];if(dec)return ["ok","declarado"];
  const d=diasHasta(ven);return d<0?["bad",`venció hace ${-d} día${-d===1?"":"s"}`]:d===0?["bad","vence hoy"]:d===1?["bad","mañana"]:d<=3?["bad",`en ${d} días`]:d<=7?["warn",`en ${d} días`]:["ok",`en ${d} días`];
}
/* ---- Inicio ---- */
const INI={filtro:"todas",orden:"vence"};
function filasCartera(per){
  return DB.empresas.filter(e=>e.activa).map(e=>{const c=cumpDe(e.ruc,per),ven=vencimiento(e.ruc,per),st=estadoMes(e.ruc,per),P=pagosDe(c);return {e,c,ven,st,P,dec:!!(c&&c.pdt_estado==="declarado")}});
}
function renderInicio(){
  if(!DB.user||!q("#inTabla"))return;
  const per=periodoPanel();
  q("#inTitulo").textContent=`Inicio · ${perLabel(per)}`;
  q("#inV10").hidden=!!DB.v10;
  const F=filasCartera(per);
  const porDec=F.filter(f=>!f.dec),urg=porDec.filter(f=>f.ven&&diasHasta(f.ven)<=3),venc=urg.filter(f=>diasHasta(f.ven)<0);
  const pend=r2c(F.reduce((s,f)=>s+f.P.pend,0)),post=r2c(F.reduce((s,f)=>s+f.P.igvPost,0)),esp=F.filter(f=>f.st.k==="espera").length;
  const prox=porDec.filter(f=>f.ven&&diasHasta(f.ven)>3).sort((a,b)=>a.ven.localeCompare(b.ven))[0];
  const nProx=prox?porDec.filter(f=>f.ven===prox.ven).length:0;
  const card=(t,v,s,cl)=>`<div class="in-kpi${cl?" "+cl:""}"><span>${t}</span><b>${v}</b><small>${s}</small></div>`;
  q("#inKpis").innerHTML=card("Por declarar",porDec.length,`de ${F.length} empresas`)
    +card("Vencen en 3 días o menos",urg.length,urg.length?(venc.length?`${venc.length} ya vencida(s)`:"revisar hoy"):prox?`próximo: ${fechaCorta(prox.ven)} (${nProx} empresa${nProx===1?"":"s"})`:"sin vencimientos cercanos",urg.length?"bad":"ok")
    +card("Tributos por pagar",`S/ ${money(pend)}`,`IGV + renta + planilla${post>0.004?` · S/ ${money(post)} de IGV postergado`:""}`)
    +card("Esperando al cliente",esp,"falta información",esp?"warn":"");
  let L=F.slice();
  if(INI.filtro==="declarar")L=L.filter(f=>!f.dec);else if(INI.filtro==="pagar")L=L.filter(f=>f.P.pend>0.004);else if(INI.filtro==="igvjusto")L=L.filter(f=>f.c&&f.c.igv_justo);else if(INI.filtro==="espera")L=L.filter(f=>f.st.k==="espera");
  L.sort(INI.orden==="monto"?(a,b)=>(b.P.pendTotal-a.P.pendTotal)||a.e.nombre.localeCompare(b.e.nombre):INI.orden==="nombre"?(a,b)=>a.e.nombre.localeCompare(b.e.nombre):(a,b)=>(a.st.k==="cerrado")-(b.st.k==="cerrado")||String(a.ven||"9").localeCompare(String(b.ven||"9"))||a.e.nombre.localeCompare(b.e.nombre));
  q("#inCumpNota").textContent=`${L.length} de ${F.length} empresa(s)${REF.cronograma.some(c=>c.periodo===per)?"":" · este periodo no tiene fechas en Tablas SUNAT"}`;
  q("#inTabla").innerHTML=L.length?L.map(({e,c,ven,st,P,dec})=>{const [pc,pt]=plazoTxt(ven,dec);const col=colorDe(e);
    const pago=!c||P.pagar<0.005?(dec?`<span class="chip ok">Sin pago</span>`:'<span class="note">—</span>'):P.pendTotal<0.005?`<span class="chip ok">Pagado</span>`:P.pend<0.005?`<span class="chip ok">Pagado</span><div class="note">IGV postergado</div>`:P.pagado>0.004?`<span class="chip warn">Parcial</span><div class="note">falta S/ ${money(P.pend)}</div>`:`<span class="chip bad">Pendiente</span>`;
    const ij=c&&c.igv_justo?`<span class="chip ok" title="El IGV de este periodo se paga ${escH(igvJustoTxt(e.ruc,per))}">Sí · IGV ${escH(igvJustoCorto(e.ruc,per))}</span>`:'<span class="chip muted">No</span>';
    return `<tr class="emp-row" style="--c:${col}">
      <td data-l="Empresa" class="wrap"><div class="emp-cell">${punto(col)}<div><b>${escH(e.nombre)}</b><div class="note mono">${e.ruc}</div></div></div></td>
      <td data-l="Vence">${ven?escH(fechaCorta(ven)):"—"}<div class="note v-${pc}">${escH(pt)}</div></td>
      <td data-l="PDT 621">${dec?`<span class="chip ok">Declarado</span><div class="note">${c.pdt_fecha?escH(fechaCorta(c.pdt_fecha)):""}${c.pdt_orden?` · N.° ${escH(c.pdt_orden)}`:""}</div>`:`<span class="chip ${ven&&diasHasta(ven)<0?"bad":"warn"}">Pendiente</span>`}</td>
      <td data-l="A pagar" class="num">${c&&P.pagar>0.004?`S/ ${money(P.pagar)}`:'<span class="note">—</span>'}</td>
      <td data-l="Pago">${pago}</td>
      <td data-l="IGV Justo">${ij}</td>
      <td data-l="Estado" class="wrap">${pillEstado(st)}<div class="note in-falta">${escH(st.falta)}</div></td>
      <td class="acc"><div class="acc-b"><button type="button" class="btn ghost sm" data-cump="${e.ruc}"${DB.v10?"":" disabled title=\"Ejecuta supabase_actualizacion_v10.sql\""}>Registrar</button><button type="button" class="linkbtn" data-ctx-ir="${e.ruc}">Trabajar</button></div></td></tr>`}).join("")
    :`<tr class="empty-row"><td colspan="8">No hay empresas con este filtro.</td></tr>`;
  renderVencimientos();
}
/* ---- Ventana: declaración y pago (la versión 11 define abrirCump, actualizarDc y guardarCump) ---- */
function abrirCump(){}
function actualizarDc(){}
async function guardarCump(ev){if(ev)ev.preventDefault()}
/* ---- Vencimientos (sección propia) ---- */
renderVencimientos=function(){
  if(!DB.user||!q("#dashVencTabla"))return;
  const per=periodoPanel();const F=filasCartera(per).sort((a,b)=>(a.st.k==="cerrado")-(b.st.k==="cerrado")||String(a.ven||"9").localeCompare(String(b.ven||"9"))||a.e.nombre.localeCompare(b.e.nombre));
  const pend=F.filter(f=>!f.dec);
  q("#dashVencNote").textContent=`${perLabel(per)} · ${pend.length} de ${F.length} empresa(s) por declarar${REF.cronograma.some(c=>c.periodo===per)?"":" · este periodo no tiene fechas en Tablas SUNAT"}`;
  q("#dashVencTabla").innerHTML=F.length?F.map(({e,c,ven,st,dec})=>{const [pc,pt]=plazoTxt(ven,dec);const col=colorDe(e);return `<tr class="emp-row" style="--c:${col}">
    <td data-l="Empresa" class="wrap"><div class="emp-cell">${punto(col)}<div><b>${escH(e.nombre)}</b><div class="note mono">${e.ruc}</div></div></div></td>
    <td data-l="Dígito" class="num mono">${e.ruc.slice(-1)}</td><td data-l="Vence">${ven?escH(fechaLarga(ven)):"—"}<div><span class="chip ${pc} sem-chip"><i class="sem ${pc}"></i>${escH(pt)}</span></div></td>
    <td data-l="Estado">${pillEstado(st,` title="${escH(pasosDe(e.ruc,per).map(p=>`${p.n} · ${p.titulo}: ${PASO_TXT[p.estado]}`).join("\n"))}"`)}</td>
    <td data-l="Falta" class="wrap note">${escH(st.falta)}</td>
    <td data-l="IGV Justo">${c&&c.igv_justo?`<span class="chip ok" title="El IGV de este periodo se paga ${escH(igvJustoTxt(e.ruc,per))}">Sí · IGV ${escH(igvJustoCorto(e.ruc,per))}</span>`:'<span class="chip muted">No</span>'}</td>
    <td class="acc"><button class="linkbtn" type="button" data-ctx-ir="${e.ruc}">Trabajar</button></td></tr>`}).join(""):`<tr class="empty-row"><td colspan="7">No hay empresas activas.</td></tr>`;
  const mas=q("#dashVencMas");if(mas)mas.hidden=true;
  const urg=pend.filter(f=>f.ven&&diasHasta(f.ven)<=3);const al=q("#dashAlertaVenc");al.hidden=!urg.length;
  if(urg.length)al.innerHTML=`<b>${urg.length} empresa(s) vencidas o por vencer en 3 días o menos (${escH(perLabel(per))}):</b> ${urg.map(f=>`${escH(f.e.nombre)} (${escH(plazoTxt(f.ven,false)[1])})`).join(", ")}.`;
};
/* ---- Barra superior: estado del mes, días al vencimiento y buscador ---- */
const renderCtx0=renderCtx;
renderCtx=function(){
  renderCtx0();
  if(!DB.user||!CTX.listo||!q("#ctxPasos"))return;
  const ven=vencimiento(CTX.ruc,CTX.periodo),vb=q("#ctxVence");
  if(CTX.ruc&&ven){const c=cumpDe(CTX.ruc,CTX.periodo);const [pc,pt]=plazoTxt(ven,!!(c&&c.pdt_estado==="declarado"));vb.innerHTML=`${escH(fechaCorta(ven))} <small class="v-${pc}">· ${escH(pt)}</small>`;vb.className=""}
  q("#ctxPasos").innerHTML=CTX.ruc?(()=>{const st=estadoMes(CTX.ruc,CTX.periodo);return `<button type="button" class="chip ${st.cls} est-chip est-btn" data-cump="${CTX.ruc}" title="${escH(st.falta)} · clic para registrar la declaración y el pago">${escH(st.txt)}</button>`})():'<span class="note">Elige una empresa</span>';
  const dl=q("#ctxBuscarLista");if(dl&&dl.dataset.n!==String(DB.empresas.length)){dl.innerHTML=DB.empresas.filter(e=>e.activa).map(e=>`<option value="${escH(e.nombre)} · ${e.ruc}">`).join("");dl.dataset.n=String(DB.empresas.length)}
};
function buscarEmpresa(t){
  t=String(t||"").trim();if(!t)return null;const d=t.replace(/\D/g,"");
  const m=t.match(/(\d{11})\s*$/);if(m){const e=DB.empresas.find(x=>x.ruc===m[1]);if(e)return e}
  const act=DB.empresas.filter(e=>e.activa);
  if(d.length>=3){const r=act.filter(e=>e.ruc.includes(d));if(r.length===1)return r[0]}
  const n=sinTildes(t).toUpperCase();const r=act.filter(e=>sinTildes(e.nombre).toUpperCase().includes(n)||sinTildes(e.alias||"").toUpperCase().includes(n));
  return r.length===1?r[0]:null;
}
/* ---- Validación de Ventas: quitar archivo ---- */
function valLimpiar(){
  VAL.libros={ventas:[],compras:[]};VAL.hojas={};VAL.archivos={};VAL.wb=null;VAL.archivo="";VAL.txtBloques=[];VAL.txtResultado="";SIRE.ventas=null;
  VAL.ruc=CTX.ruc;VAL.periodo=CTX.periodo;q("#sunatFile").value="";renderSunat();aviso("Archivo quitado");
}
/* ---- Cruce con la propuesta del SIRE ---- */
const SIRE={ventas:null,compras:null};
const claveCpe=(tipo,serie,num,ruc)=>`${rcTipo(tipo)}|${rcSerie(serie)}|${String(+String(num||"").replace(/\D/g,"")||0)}${ruc!=null?"|"+String(ruc).replace(/\D/g,""):""}`;
async function cargarSire(libro,file){
  try{const r=await leerUnArchivo(file.name,file,libro);const docs=r.filter(x=>!x.omitido&&!x.mapear&&x.fuente==="sire");
    if(!docs.length){aviso("Ese archivo no parece la propuesta del SIRE (RVIE de ventas o RCE de compras)");return}
    SIRE[libro]={archivo:file.name,docs};aviso(`Propuesta del SIRE: ${docs.length} comprobante(s)`);renderSire(libro);
  }catch(err){aviso("No se pudo leer el archivo: "+(err.message||err))}
}
function cruceSire(libro){
  const S=SIRE[libro];if(!S)return null;
  const reg=libro==="ventas"?(VAL.libros.ventas||[]).map(f=>({k:claveCpe(f.tipo,f.serie,f.numeroOrig||f.numero),txt:`${rcSerie(f.serie)}-${f.numeroOrig||f.numero}`,fila:f.fila,nombre:f.nombre||"",total:+f.total||0}))
    :(RC.excel?RC.excel.filas:[]).map(f=>({k:claveCpe(f.tipo,f.serie,f.numeroOrig||f.numero,f.doc),txt:`${rcSerie(f.serie)}-${f.numeroOrig||f.numero}`,fila:f.fila,nombre:f.nombre||"",total:+f.total||0}));
  if(!reg.length)return {sinRegistro:true,S};
  const sire=S.docs.map(d=>({k:libro==="ventas"?claveCpe(d.tipo,d.serie,d.numero):claveCpe(d.tipo,d.serie,d.numero,d.emisorRuc),txt:`${d.serie}-${d.numero}`,nombre:libro==="ventas"?d.receptorNombre:d.emisorNombre,fecha:d.fecha,total:d.total}));
  const ks=new Set(reg.map(r=>r.k)),kr=new Set(sire.map(r=>r.k));
  return {S,soloSire:sire.filter(x=>!ks.has(x.k)),soloReg:reg.filter(x=>!kr.has(x.k)),ambos:reg.filter(x=>kr.has(x.k)).length,nReg:reg.length,nSire:sire.length};
}
function renderSire(libro){
  const box=q(libro==="ventas"?"#sunatSireRes":"#rcSireRes"),qb=q(libro==="ventas"?"#sunatSireQuitar":"#rcSireQuitar"),nm=q(libro==="ventas"?"#sunatSireNombre":"#rcSireNombre");if(!box)return;
  const R=cruceSire(libro);qb.hidden=!R;nm.textContent=R?R.S.archivo:`Propuesta del SIRE (${libro==="ventas"?"RVIE":"RCE"}) en CSV o Excel`;
  if(!R){box.innerHTML="";box.hidden=true;return}box.hidden=false;
  if(R.sinRegistro){box.innerHTML=`<p class="note" style="margin:0">Propuesta del SIRE cargada (${R.S.docs.length} comprobante(s)). Sube también el ${libro==="ventas"?"Registro de Ventas o la liquidación":"Registro de Compras (Excel)"} para cruzarlos.</p>`;return}
  const lista=(a,f)=>a.slice(0,25).map(f).join("")+(a.length>25?`<li class="note">… y ${a.length-25} más</li>`:"");
  box.innerHTML=`<p style="margin:0"><b>${R.ambos}</b> comprobante(s) coinciden · registro: ${R.nReg} · SIRE: ${R.nSire}</p>
    ${R.soloSire.length?`<article class="alerta alerta-warn"><div class="alerta-head"><span class="chip warn">${R.soloSire.length}</span><b>Están en el SIRE y no en tu registro</b></div><p>Suele ser un comprobante que falta registrar o que se registró en otro periodo.</p><ul class="sire-l">${lista(R.soloSire,x=>`<li><span class="mono">${escH(x.txt)}</span> · ${escH(x.nombre||"")} · ${escH(x.fecha||"")} · S/ ${money(x.total)}</li>`)}</ul></article>`:""}
    ${R.soloReg.length?`<article class="alerta alerta-bad"><div class="alerta-head"><span class="chip bad">${R.soloReg.length}</span><b>Están en tu registro y no en el SIRE</b></div><p>Revisa si el comprobante existe o si corresponde a otro periodo.</p><ul class="sire-l">${lista(R.soloReg,x=>`<li><span class="mono">${escH(x.txt)}</span>${x.fila?` · fila ${x.fila}`:""} · ${escH(x.nombre)} · S/ ${money(x.total)}</li>`)}</ul></article>`:""}
    ${!R.soloSire.length&&!R.soloReg.length?`<article class="alerta alerta-ok"><div class="alerta-head"><span class="chip ok">✓</span><b>El registro y el SIRE coinciden</b></div></article>`:""}`;
}
const renderSunat0=renderSunat;renderSunat=function(){renderSunat0();if(!q("#sunatQuitar"))return;q("#sunatQuitar").hidden=!(VAL.libros.ventas.length||VAL.archivo);renderSire("ventas")};
const renderCompras0=renderCompras;renderCompras=function(conError){renderCompras0(conError);if(q("#rcSireRes"))renderSire("compras")};
/* ---- Asientos CONCAR: solo lo que se sube aquí ---- */
docsDe=function(libro){
  const C=CON.docs[libro];
  if(!C||!C.lista.length)return {fuente:"archivos",ruc:CTX.ruc,periodo:CTX.periodo,filas:[]};
  return {fuente:"archivos",ruc:C.ruc,periodo:C.periodo||CTX.periodo,filas:C.lista.filter(d=>!d.anulado).map(d=>{
    const v=libro==="ventas";return {clave:d.id,tipo:d.tipo,serie:d.serie,numero:d.numero,fecha:d.fecha,fvenc:d.fvenc,docTipo:v?(d.receptorTipoDoc||tdocIdent(d.receptorDoc)):"6",doc:v?d.receptorDoc:d.emisorRuc,
      nombre:v?d.receptorNombre:d.emisorNombre,moneda:d.moneda,tc:d.tc,base:d.base,igv:d.igv,nograv:r2c(d.exonerado+d.inafecto+d.isc+d.otros),icbper:d.icbper,total:d.total,desc:d.desc,ref:d.ref,detr:d.detr}})};
};
/* referencia de notas de crédito y débito */
const esNota=t=>t==="07"||t==="08";
function refIncompleta(d){if(!esNota(d.tipo))return "";const r=d.ref||{};const f=[];if(!r.serie||!r.numero)f.push("la serie y el número");if(!r.fecha)f.push("la fecha");return f.length?`falta ${f.join(" y ")} del comprobante que modifica`:""}
const revisarDoc0=revisarDoc;
revisarDoc=function(d,libro,ruc){revisarDoc0(d,libro,ruc);const r=refIncompleta(d);if(r&&!d.anulado)d.problemas.push(`Nota de ${d.tipo==="07"?"crédito":"débito"}: ${r}`);return d};
function editarRef(libro,id,k,val){
  const C=CON.docs[libro];const d=C&&C.lista.find(x=>x.id===id);if(!d)return;
  d.ref=d.ref||{tipo:"01",serie:"",numero:"",fecha:""};
  if(k==="refTipo")d.ref.tipo=val;
  else if(k==="refNum"){const m=String(val).toUpperCase().replace(/\s+/g,"").match(/^([A-Z0-9]{1,4})-?0*(\d{1,8})$/);if(m){d.ref.serie=m[1];d.ref.numero=m[2]}else{const [s,n]=String(val).toUpperCase().split("-");d.ref.serie=(s||"").trim();d.ref.numero=String(n||"").replace(/\D/g,"").replace(/^0+(?=\d)/,"")}}
  else if(k==="refFecha")d.ref.fecha=fechaCpe(val)||String(val).trim();
  revisarDoc(d,libro,C.ruc);renderConcar();
}
/* archivos subidos (agrupados por el archivo que subiste) */
function archivosDe(C){
  const m=new Map();const add=(n,k,o)=>{const x=m.get(n)||{nombre:n,docs:0,omitidos:0,exactos:0,revisar:0,fuentes:new Set()};if(k==="doc"){x.docs++;if(o.confianza==="exacto")x.exactos++;if(o.problemas&&o.problemas.length)x.revisar++;x.fuentes.add(o.fuente)}else x.omitidos++;m.set(n,x)};
  for(const d of C.lista)add(d.paquete||d.archivo,"doc",d);for(const o of C.omitidos)add(o.paquete||o.archivo,"om",o);
  return [...m.values()];
}
const FUENTE_ARCH={xml:"XML",qr:"Código QR",pdf:"PDF",ocr:"Foto (texto)",sire:"SIRE",registro:"Registro"};
function renderArchivosCpe(libro){
  const box=q("#cpeArchivosLista");if(!box)return;const C=CON.docs[libro];
  if(!C||!(C.lista.length||C.omitidos.length||C.mapear)){box.hidden=true;box.innerHTML="";return}
  const A=archivosDe(C);box.hidden=false;
  box.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center"><b>Archivos subidos (${A.length+(C.mapear&&!A.some(a=>a.nombre===(C.mapear.paquete||C.mapear.archivo))?1:0)})</b><button type="button" class="btn ghost sm" id="cpeQuitarTodo2">Quitar todos</button></div>
    <div class="scroll"><table class="cfg-tbl arch-tbl"><thead><tr><th>Archivo</th><th class="num">Comprobantes</th><th>Lectura</th><th></th></tr></thead><tbody>
    ${A.map(a=>`<tr><td class="wrap">${escH(a.nombre)}</td><td class="num">${a.docs}</td><td>${a.docs?[...a.fuentes].map(f=>`<span class="chip ${["xml","qr","sire","registro"].includes(f)?"ok":"warn"}">${escH(FUENTE_ARCH[f]||f)}</span>`).join(" "):""}${a.revisar?` <span class="chip warn">${a.revisar} por revisar</span>`:""}${a.omitidos?` <span class="chip muted">${a.omitidos} sin leer</span>`:""}</td>
      <td class="acc"><button type="button" class="linkbtn bad" data-quitararch="${escH(a.nombre)}">Quitar</button></td></tr>`).join("")}
    ${C.mapear&&!A.some(a=>a.nombre===(C.mapear.paquete||C.mapear.archivo))?`<tr><td class="wrap">${escH(C.mapear.paquete||C.mapear.archivo||C.mapear.hoja)}</td><td class="num">—</td><td><span class="chip warn">Falta asignar columnas</span></td><td class="acc"><button type="button" class="linkbtn bad" data-quitararch="${escH(C.mapear.paquete||C.mapear.archivo||"")}" data-mapear="1">Quitar</button></td></tr>`:""}
    </tbody></table></div>`;
}
function quitarArchivoCpe(libro,nombre,mapear){
  const C=CON.docs[libro];if(!C)return;
  if(mapear){C.mapear=null}
  const fuera=C.lista.filter(d=>(d.paquete||d.archivo)===nombre);for(const d of fuera)delete CON.manual[(libro==="compras"?"C|":"V|")+d.id];
  C.lista=C.lista.filter(d=>(d.paquete||d.archivo)!==nombre);C.omitidos=C.omitidos.filter(o=>(o.paquete||o.archivo)!==nombre);
  if(C.mapear&&(C.mapear.paquete||C.mapear.archivo)===nombre)C.mapear=null;
  const per=modaPeriodo(C.lista);C.periodo=per||C.periodo;aviso(`Quitado: ${nombre}`);renderConcar();
}
const renderCpePanel0=renderCpePanel;
renderCpePanel=function(libro){
  renderCpePanel0(libro);q("#cpeOrigenBox").hidden=true;renderArchivosCpe(libro);
  /* casillas de referencia en notas de crédito y débito */
  const C=CON.docs[libro];if(!C)return;
  for(const d of C.lista){if(!esNota(d.tipo))continue;const btn=q(`#cpeTabla [data-cpequitar="${d.id}"]`);if(!btn)continue;const td=btn.closest("tr").children[13];if(!td||td.querySelector(".ref-box"))continue;
    const r=d.ref||{};const falta=refIncompleta(d);
    td.insertAdjacentHTML("afterbegin",`<div class="ref-box${falta?" ref-falta":""}"><span class="note">Modifica a:</span> <select data-cperef="${d.id}" data-k="refTipo" aria-label="Tipo del comprobante que modifica">${["01","03","07","08","12"].map(x=>`<option value="${x}"${(r.tipo||"01")===x?" selected":""}>${({"01":"FT","03":"BV","07":"NA","08":"ND","12":"TK"})[x]}</option>`).join("")}</select>
      <input data-cperef="${d.id}" data-k="refNum" value="${escH(r.serie?`${r.serie}-${r.numero||""}`:"")}" size="11" placeholder="E001-419" aria-label="Serie y número que modifica">
      <input data-cperef="${d.id}" data-k="refFecha" value="${escH(r.fecha||"")}" size="9" placeholder="dd/mm/aaaa" aria-label="Fecha del comprobante que modifica"${!r.fecha?' class="falta"':""}></div>`)}
};
/* planilla: liquidación propia en Asientos CONCAR */
let PL_TPL="";
function crearMotorPlanilla(){
  const host=document.createElement("div");host.className="pl-motor";host.setAttribute("aria-hidden","true");host.innerHTML=PL_TPL;document.body.appendChild(host);
  const saved=ENGINE&&ENGINE.guardado?ENGINE.guardado():{ruc:CTX.ruc,settingsBy:{},over:{},rh:{}};
  const eng=startEngine({root:host,empresas:DB.empresas,codigos:DB.codigos,saved,onSave:()=>{},onNewEmpresa:altaDesdeExcel,onExport:()=>{},onEmpresa:()=>{},onWorkbook:()=>{}});
  return {host,eng};
}
async function cargarLiqConcar(file){
  if(!PL_TPL){aviso("La página aún no termina de cargar");return}
  quitarLiqConcar(true);
  const m=crearMotorPlanilla();CON.plMotor=m;CON.plArchivo=file.name;CON.plCargando=true;renderConcar();
  const inp=m.host.querySelector("#filePlanilla");const dt=new DataTransfer();dt.items.add(file);inp.files=dt.files;inp.dispatchEvent(new Event("change",{bubbles:true}));
  for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,100));if(m.eng.estado().cargado&&m.eng.asientoPlanilla())break}
  CON.plCargando=false;
  if(!m.eng.asientoPlanilla()){aviso("No se pudo leer la liquidación: revisa que sea el Excel de liquidación de impuestos");quitarLiqConcar(true)}
  else{const a=m.eng.asientoPlanilla();aviso(`Liquidación leída: ${a.trabajadores.length} trabajador(es) · ${perLabel(a.periodo)}`)}
  renderConcar();
}
function quitarLiqConcar(silencio){if(CON.plMotor){CON.plMotor.host.remove();CON.plMotor=null}CON.plArchivo="";CON.ccEdit={};CON.revisado={};if(!silencio){aviso("Liquidación quitada");renderConcar()}}
planillaDatos=function(){const E=CON.plMotor&&CON.plMotor.eng;const a=E&&E.asientoPlanilla?E.asientoPlanilla():null;if(!a)return null;if(!a._x)a._x=extrasPlanilla(a);return a};
concarEmpresa=(function(prev){return function(){if(CON.tab==="planilla"){const a=planillaDatos();return a?{ruc:a.ruc,periodo:a.periodo}:{ruc:CTX.ruc,periodo:CTX.periodo}}return prev()}})(concarEmpresa);
const renderConcar0=renderConcar;
renderConcar=function(){
  renderConcar0();
  const t=CON.tab;
  if(t!=="ventas"&&t!=="compras"){const rv=q("#cpeRevision");if(rv)rv.hidden=true}
  if(t==="planilla"){const a=planillaDatos(),e=a?DB.empresas.find(x=>x.ruc===a.ruc):null;
    q("#plLiqNombre").textContent=CON.plCargando?`Leyendo ${CON.plArchivo}…`:CON.plArchivo||"Liquidación de impuestos del mes (.xlsx)";q("#plLiqQuitar").hidden=!CON.plArchivo;
    q("#plLiqInfo").innerHTML=a?`<b>${escH(e?e.nombre:a.ruc)}</b> · ${escH(perLabel(a.periodo))} · ${a.trabajadores.length} trabajador(es)`:"";
    const av=q("#plLiqAviso");const dif=a&&(a.ruc!==CTX.ruc||a.periodo!==CTX.periodo);av.hidden=!dif;
    if(dif)av.innerHTML=`La liquidación es de <b>${escH(e?e.nombre:a.ruc)}</b> · ${escH(perLabel(a.periodo))} y la barra de arriba dice ${escH((DB.empresas.find(x=>x.ruc===CTX.ruc)||{}).nombre||"otra empresa")} · ${escH(perLabel(CTX.periodo))}. Los asientos se arman con la liquidación. <button type="button" class="linkbtn" id="plLiqUsar">Usar en la barra</button>`;
    q("#concarOrigen").innerHTML=a?`Planilla de <b>${escH(e?e.nombre:a.ruc)}</b> · ${perLabel(a.periodo)} · ${a.trabajadores.length} trabajador(es) · archivo «${escH(CON.plArchivo)}».`:"Sube la liquidación del mes en el recuadro de arriba: salen el registro de planilla y la provisión de beneficios sociales.";
  }
  if(t==="ventas"||t==="compras"){
    const C=CON.docs[t];if(!C||!C.lista.length)q("#concarOrigen").innerHTML=`Sube aquí los comprobantes de ${t==="ventas"?"venta":"compra"} de <b>${escH((DB.empresas.find(x=>x.ruc===CTX.ruc)||{}).nombre||"la empresa de la barra")}</b> · ${escH(perLabel(CTX.periodo))}: PDF, XML, fotos o un ZIP, la propuesta del SIRE o el registro de la facturadora. Los asientos solo usan lo que se sube aquí.`;
    const notas=C?C.lista.filter(d=>!d.anulado&&refIncompleta(d)):[];
    if(notas.length){const box=q("#concarAlertas");box.hidden=false;const art=`<article class="alerta alerta-bad"><div class="alerta-head"><span class="chip bad">${notas.length}</span><b>Notas de crédito o débito sin la referencia completa</b></div><p>${notas.slice(0,8).map(d=>`${escH(d.serie)}-${escH(d.numero)}: ${escH(refIncompleta(d))}`).join("<br>")}${notas.length>8?"<br>…":""}</p><p class="note">Complétala en la tabla de revisión («Modifica a»). CONCAR la necesita para el registro.</p></article>`;
      const l=box.querySelector(".alertas-lista");if(l)l.insertAdjacentHTML("afterbegin",art);else box.innerHTML=`<div class="alertas-lista">${art}</div>`}
  }
};
/* ---- Informe del mes para el directorio ---- */
function varTxt(a,b){if(a==null||b==null||!b)return null;return r2c((a-b)/Math.abs(b)*100)}
const pctTxt=p=>Math.abs(p).toLocaleString("es-PE",{maximumFractionDigits:Math.abs(p)>=10?0:1});
function flecha(p,mejorSube){if(p==null)return '<span class="note">sin dato para comparar</span>';const sube=p>=0;const bien=mejorSube?sube:!sube;return `<span class="${Math.abs(p)<0.5?"":bien?"t-ok":"t-bad"}">${sube?"▲":"▼"} ${pctTxt(p)} %</span>`}
function frasesInforme(ruc,per){
  const c=cumpDe(ruc,per),ant=cumpDe(ruc,perMas(per,-1)),P=pagosDe(c);const mesAnt=perLabel(perMas(per,-1)).split(" ")[0].toLowerCase();const out=[];
  if(c&&c.ventas!=null&&ant&&ant.ventas!=null&&+ant.ventas){const v=varTxt(+c.ventas,+ant.ventas);out.push(Math.abs(v)<0.5?`Este mes la empresa vendió lo mismo que en ${mesAnt}.`:`Este mes la empresa vendió ${pctTxt(v)} % ${v>0?"más":"menos"} que en ${mesAnt}.`)}
  else if(c&&c.ventas!=null)out.push(`Este mes la empresa vendió S/ ${money(c.ventas)}.`);
  if(c&&ant&&c.ventas!=null&&c.compras!=null&&ant.ventas&&ant.compras){const vv=varTxt(+c.ventas,+ant.ventas),vc=varTxt(+c.compras,+ant.compras);if(vc>vv+5)out.push("Las compras subieron más que las ventas; conviene revisar si fueron inversiones o gastos que se repetirán.")}
  if(c&&P.pagado>0.004)out.push(`Pagó S/ ${money(P.pagado)} en impuestos${c.fecha_pago?` (${fechaCorta(c.fecha_pago)})`:""}.`);
  if(c&&c.pdt_estado==="declarado")out.push(`La declaración del mes se presentó el ${fechaCorta(c.pdt_fecha)}.`);
  if(c&&P.pend>0.004)out.push(`Queda por pagar S/ ${money(P.pend)}.`);
  if(c&&c.igv_justo)out.push(`Se acogió al IGV Justo: el IGV del mes (S/ ${money(c.igv_pagar)}) se paga ${igvJustoTxt(ruc,per).startsWith("con ")?igvJustoTxt(ruc,per):"hasta el "+igvJustoTxt(ruc,per)}.`);
  if(c&&c.deuda_sunat==="ninguna")out.push("Está al día con SUNAT: no tiene deudas ni fraccionamientos pendientes.");
  else if(c&&c.deuda_sunat==="fraccionamiento")out.push("Tiene un fraccionamiento vigente con SUNAT.");
  else if(c&&c.deuda_sunat==="deuda")out.push("Tiene deuda pendiente con SUNAT; conviene regularizarla.");
  return out;
}
function graficoInforme(ruc,per){
  const pers=[...Array(12)].map((_,i)=>perMas(per,i-11));const V=pers.map(p=>{const c=cumpDe(ruc,p);return c&&c.ventas!=null?+c.ventas:null}),Cc=pers.map(p=>{const c=cumpDe(ruc,p);return c&&c.compras!=null?+c.compras:null});
  const vals=[...V,...Cc].filter(v=>v!=null);if(!vals.length)return `<p class="note">Aún no hay ventas ni compras registradas en los últimos 12 meses. Regístralas en «Declaración y pago».</p>`;
  const m0=Math.max(...vals,1),mag=Math.pow(10,Math.floor(Math.log10(m0))),max=[1,1.2,1.5,2,2.5,3,4,5,6,8,10].map(f=>f*mag).find(x=>x>=m0)||m0,W=520,H=200,x0=48,y0=16,w=W-x0-10,h=H-y0-30;const X=i=>x0+i*(w/11),Y=v=>y0+h-(v/max)*h;
  const linea=(arr,col,dash)=>{let d="",on=false;arr.forEach((v,i)=>{if(v==null){on=false;return}d+=`${on?"L":"M"}${X(i).toFixed(1)},${Y(v).toFixed(1)} `;on=true});return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.6"${dash?' stroke-dasharray="6 4"':""}/>`+arr.map((v,i)=>v==null?"":`<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" fill="${col}"/>`).join("")};
  const ticks=[0,.25,.5,.75,1].map(f=>max*f);const fmtK=v=>v>=1e6?`${(v/1e6).toLocaleString("es-PE",{maximumFractionDigits:1})} mill.`:v>=1000?`${Math.round(v/1000).toLocaleString("es-PE")} mil`:Math.round(v).toLocaleString("es-PE");
  return `<svg viewBox="0 0 ${W} ${H}" class="inf-graf" role="img" aria-label="Ventas y compras de los últimos 12 meses">${ticks.map(t=>`<line x1="${x0}" x2="${W-10}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${x0-6}" y="${Y(t)+4}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtK(t)}</text>`).join("")}
    ${pers.map((p,i)=>`<text x="${X(i)}" y="${H-10}" text-anchor="middle" font-size="10" fill="var(--muted)">${MESES_UI[+p.slice(4)-1].slice(0,3).toLowerCase()}</text>`).join("")}${linea(V,"#175e50")}${linea(Cc,"#c27d0e",true)}</svg>
    <div class="inf-ley"><span><i style="background:#175e50"></i>Ventas</span><span><i style="background:#c27d0e"></i>Compras</span></div>`;
}
function semaforoInforme(ruc,per){
  const c=cumpDe(ruc,per),P=pagosDe(c),x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===per),ven=vencimiento(ruc,per);
  const fila=(t,cl,v)=>`<tr><td>${t}</td><td class="num"><span class="chip ${cl}">${v}</span></td></tr>`;
  return `<table class="inf-sem">${fila("Declaración de impuestos (PDT 621)",c&&c.pdt_estado==="declarado"?"ok":ven&&diasHasta(ven)<0?"bad":"warn",c&&c.pdt_estado==="declarado"?"Al día":ven&&diasHasta(ven)<0?"Vencida":"Pendiente")}
    ${fila("Pago de impuestos",!c||P.pagar<0.005?(c&&c.pdt_estado==="declarado"?"ok":"muted"):P.pend<0.005?"ok":"warn",!c||P.pagar<0.005?(c&&c.pdt_estado==="declarado"?"Sin monto a pagar":"Sin dato"):P.pend<0.005?"Pagado":`Falta S/ ${money(P.pend)}`)}
    ${fila("Planilla (PLAME)",c&&c.sin_plame?"ok":x&&x.estado==="declarado"?"ok":x?"warn":"muted",c&&c.sin_plame?"Sin planilla":x&&x.estado==="declarado"?"Al día":x?"En proceso":"Pendiente")}
    ${fila("Detracciones",c&&c.detracciones==="al_dia"?"ok":c&&c.detracciones==="pendiente"?"warn":"muted",c&&c.detracciones==="al_dia"?"Al día":c&&c.detracciones==="pendiente"?"Pendientes":"Sin dato")}
    ${fila("Deudas con SUNAT",c&&c.deuda_sunat==="ninguna"?"ok":c&&c.deuda_sunat==="fraccionamiento"?"warn":c&&c.deuda_sunat==="deuda"?"bad":"muted",c&&c.deuda_sunat==="ninguna"?"Ninguna":c&&c.deuda_sunat==="fraccionamiento"?"Fraccionamiento":c&&c.deuda_sunat==="deuda"?"Con deuda":"Sin dato")}</table>`;
}
function renderInforme(){
  const box=q("#infPagina");if(!box||!DB.user)return;
  const ruc=CTX.ruc,per=CTX.periodo,e=DB.empresas.find(x=>x.ruc===ruc);
  q("#infV10").hidden=!!DB.v10;
  if(!e){box.innerHTML=`<p class="note">Elige la empresa y el periodo en la barra de arriba.</p>`;return}
  const c=cumpDe(ruc,per),ant=cumpDe(ruc,perMas(per,-1)),ly=cumpDe(ruc,perMas(per,-12)),P=pagosDe(c);const col=colorDe(e);
  const kpi=(t,v,s)=>`<div class="inf-kpi"><span>${t}</span><b>${v}</b><small>${s}</small></div>`;
  const mesAnt=perLabel(perMas(per,-1)).split(" ")[0].toLowerCase(),mesLy=`${perLabel(per).split(" ")[0].toLowerCase().slice(0,3)} ${+per.slice(0,4)-1}`;
  const vs=(k,mejorSube)=>c&&c[k]!=null?`${flecha(varTxt(+c[k],ant&&ant[k]!=null?+ant[k]:null),mejorSube)} vs. ${mesAnt} · ${flecha(varTxt(+c[k],ly&&ly[k]!=null?+ly[k]:null),mejorSube)} vs. ${mesLy}`:'<span class="note">sin dato: regístralo en «Declaración y pago»</span>';
  const texto=c&&c.informe_texto?c.informe_texto:frasesInforme(ruc,per).join("\n");
  box.style.setProperty("--c",col);
  box.innerHTML=`<header class="inf-cab"><span class="inf-logo">${marca(e,true)}</span><div><h2>${escH(e.nombre)}</h2><p>Informe del mes · ${escH(perLabel(per).toLowerCase())} · preparado por INORDER - Equipo contable</p></div></header>
    ${!c?`<div class="alertbox no-print">Aún no hay datos de ${escH(perLabel(per).toLowerCase())} para esta empresa. <button type="button" class="linkbtn" data-cump="${ruc}">Registrar ventas, compras, declaración y pago</button></div>`:""}
    <div class="inf-kpis">${kpi("Ventas del mes",c&&c.ventas!=null?`S/ ${money(c.ventas)}`:"—",vs("ventas",true))}${kpi("Compras del mes",c&&c.compras!=null?`S/ ${money(c.compras)}`:"—",vs("compras",false))}${kpi("Impuestos pagados",`S/ ${money(P.pagado)}`,c?`IGV ${money(c.igv_pagado)} · Renta ${money(c.renta_pagado)} · Planilla ${money(c.planilla_pagado)}`:"sin dato")}</div>
    <section class="inf-frases"><h3>En pocas palabras</h3><ul id="infLista">${texto.split("\n").filter(s=>s.trim()).map(s=>`<li>${escH(s)}</li>`).join("")||'<li class="note">Sin datos suficientes para el resumen.</li>'}</ul>
      <div class="no-print"><textarea id="infTexto" rows="4" maxlength="4000" aria-label="Texto del resumen (una frase por línea)">${escH(texto)}</textarea>
      <div class="row" style="gap:8px"><button type="button" class="btn ghost sm" id="infGuardar"${DB.v10&&c?"":" disabled"}>Guardar texto</button><button type="button" class="linkbtn" id="infRegen">Volver a generar las frases</button><span class="note">Una frase por línea. Puedes editarlas antes de descargar.</span></div></div></section>
    <div class="inf-grid"><section><h3>Ventas y compras, últimos 12 meses</h3>${graficoInforme(ruc,per)}</section><section><h3>¿Está al día?</h3>${semaforoInforme(ruc,per)}</section></div>
    <footer class="inf-glos"><b>Glosario</b><p><b>IGV:</b> impuesto que se cobra en cada venta; se paga a SUNAT descontando el IGV de las compras. · <b>Renta:</b> pago a cuenta mensual del impuesto sobre las ganancias del año. · <b>Detracción:</b> parte del pago que el cliente deposita en una cuenta del Banco de la Nación para pagar impuestos. · <b>PLAME:</b> declaración mensual de la planilla. · <b>Ventas menos compras no es la utilidad:</b> faltan planilla, alquileres, depreciación y otros gastos.</p></footer>`;
}
async function guardarInformeTexto(){
  const ruc=CTX.ruc,per=CTX.periodo,c=cumpDe(ruc,per);if(!c||!DB.v10)return;const t=q("#infTexto").value.slice(0,4000);
  const {error}=await sb.from("cumplimiento").update({informe_texto:t,actualizado_por:DB.user.email||""}).eq("ruc_empresa",ruc).eq("periodo",per);
  if(error){aviso(mensajeError(error));return}c.informe_texto=t;aviso("Texto del informe guardado");renderInforme();
}
function imprimirInforme(){
  if(!CTX.ruc){aviso("Elige la empresa");return}
  const t=q("#infTexto");if(t){const l=q("#infLista");l.innerHTML=t.value.split("\n").filter(s=>s.trim()).map(s=>`<li>${escH(s)}</li>`).join("")}
  const e=DB.empresas.find(x=>x.ruc===CTX.ruc);const tit=document.title;document.title=`Informe ${e?e.nombre:CTX.ruc} ${perLabel(CTX.periodo)}`;
  document.body.classList.add("imprime-informe");setTimeout(()=>{window.print();setTimeout(()=>{document.body.classList.remove("imprime-informe");document.title=tit},300)},50);
}
function enlazarV10(){
  q("#inFiltro").addEventListener("change",e=>{INI.filtro=e.target.value;renderInicio()});
  q("#inOrden").addEventListener("change",e=>{INI.orden=e.target.value;renderInicio()});
  document.addEventListener("click",e=>{const b=e.target.closest("[data-cump]");if(b&&!b.disabled){e.preventDefault();abrirCump(b.dataset.cump,CTX.sec==="informe"||b.classList.contains("est-btn")?CTX.periodo:periodoPanel())}});
  q("#formCump").addEventListener("submit",guardarCump);q("#formCump").addEventListener("input",actualizarDc);q("#formCump").addEventListener("change",actualizarDc);
  q("#dcCancelar").addEventListener("click",()=>q("#dlgCump").close());
  q("#ctxBuscar").addEventListener("change",e=>{const em=buscarEmpresa(e.target.value);if(em){ctxDesde({ruc:em.ruc},"barra");e.target.value="";e.target.classList.remove("bad")}else if(e.target.value.trim()){e.target.classList.add("bad");aviso("No encontré una sola empresa con ese nombre o RUC")}});
  q("#ctxBuscar").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();e.target.dispatchEvent(new Event("change"))}});
  q("#sunatQuitar").addEventListener("click",valLimpiar);
  for(const [l,inp,qb] of [["ventas","#sunatSireFile","#sunatSireQuitar"],["compras","#rcSireFile","#rcSireQuitar"]]){
    q(inp).addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)cargarSire(l,f)});
    q(qb).addEventListener("click",()=>{SIRE[l]=null;renderSire(l)});
  }
  q("#plLiqFile").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)cargarLiqConcar(f)});
  {const d=q("#plLiqDrop");d.addEventListener("dragover",e=>{e.preventDefault();d.classList.add("over")});d.addEventListener("dragleave",()=>d.classList.remove("over"));d.addEventListener("drop",e=>{e.preventDefault();d.classList.remove("over");const f=e.dataTransfer.files[0];if(f)cargarLiqConcar(f)})}
  q("#plLiqQuitar").addEventListener("click",()=>quitarLiqConcar(false));
  const sec=q("#sec-concar");
  sec.addEventListener("click",e=>{
    const a=e.target.closest("[data-quitararch]");if(a){quitarArchivoCpe(CON.tab,a.dataset.quitararch,!!a.dataset.mapear);return}
    if(e.target.closest("#cpeQuitarTodo2")){q("#cpeQuitarTodo").click();return}
    if(e.target.closest("#plLiqUsar")){const x=planillaDatos();if(x)ctxDesde({ruc:x.ruc,periodo:x.periodo},"concar");return}
  });
  sec.addEventListener("change",e=>{const t=e.target.closest("[data-cperef]");if(t)editarRef(CON.tab,t.dataset.cperef,t.dataset.k,t.value)});
  q("#infPdf").addEventListener("click",imprimirInforme);
  q("#sec-informe").addEventListener("click",e=>{if(e.target.closest("#infGuardar"))guardarInformeTexto();if(e.target.closest("#infRegen")){q("#infTexto").value=frasesInforme(CTX.ruc,CTX.periodo).join("\n");q("#infLista").innerHTML=q("#infTexto").value.split("\n").filter(s=>s.trim()).map(s=>`<li>${escH(s)}</li>`).join("")}});
  q("#sec-informe").addEventListener("input",e=>{if(e.target.id==="infTexto")q("#infLista").innerHTML=e.target.value.split("\n").filter(s=>s.trim()).map(s=>`<li>${escH(s)}</li>`).join("")});
}

const renderPanel0=renderPanel;renderPanel=function(){renderPanel0();renderInicio()};
const aplicarCtx0=aplicarCtx;aplicarCtx=function(o){aplicarCtx0(o);if(DB.user&&CTX.sec==="informe")renderInforme();if(DB.user&&CTX.sec==="concar")renderConcar()};
const irA0=irA;irA=function(sec){irA0(sec);if(CTX.sec==="panel")renderInicio();if(CTX.sec==="venc")renderVencimientos();if(CTX.sec==="informe")renderInforme()};

/* ---------- 12. Versión 11: ficha de empresa, PDT 601 y tributos del mes, fraccionamientos y funciones del estudio ---------- */
const V11={catalogo:[],fracc:[],calendario:[],honorarios:[],abiertos:new Set(),aud:new Map()};
async function cargarV11(){
  DB.v11=false;V11.catalogo=[];V11.fracc=[];V11.calendario=[];V11.honorarios=[];V11.aud=new Map();
  try{
    const [cat,fr,cal]=await Promise.all([traerTodo("tributos_catalogo","*","id"),traerTodo("fraccionamientos","*","id"),traerTodo("obligaciones_calendario","*","id")]);
    V11.catalogo=cat;V11.fracc=fr;V11.calendario=cal;DB.v11=true;
  }catch(err){if(esFaltaTabla(err))return;throw err}
  if(DB.admin){try{V11.honorarios=await traerTodo("honorarios","*","id")}catch(err){V11.honorarios=[]}}
}
const REG_TXT={"":"Régimen sin definir",general:"Régimen General",mype:"MYPE Tributario",rer:"Régimen Especial (RER)",nrus:"Nuevo RUS"};
const FORMA_TXT={"":"—",cargo_cuenta:"Cargo en cuenta",nps:"NPS / bancos",compensacion:"Compensación",detracciones:"Cuenta de detracciones",otro:"Otro"};
const empDe=ruc=>DB.empresas.find(e=>e.ruc===ruc)||null;
const mesesEntre=(a,b)=>(+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(4)-+a.slice(4));
const isoLocal=d=>`${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
function ultimoHabil(per){const d=new Date(Date.UTC(+per.slice(0,4),+per.slice(4),0));while(d.getUTCDay()===0||d.getUTCDay()===6)d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)}
const nomCorto=em=>{const n=String(em||"").split("@")[0].replace(/[._\-0-9]+/g," ").trim();return n?n.replace(/(^|\s)\S/g,c=>c.toUpperCase()):""};
const inicialesResp=em=>nomCorto(em).split(" ").filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase()||"?";
function equipo(){const s=new Set();if(DB.user&&DB.user.email)s.add(String(DB.user.email).toLowerCase());for(const e of DB.empresas)if(e.responsable)s.add(e.responsable.toLowerCase());return [...s].sort()}
/* ---- Fraccionamientos ---- */
const fraccDe=ruc=>V11.fracc.filter(f=>f.ruc_empresa===ruc);
const nombreFracc=f=>`Fraccionamiento${f.tipo==="art36"?" art. 36":""}${f.resolucion?` · ${f.resolucion}`:""}`;
/* La cuota que se paga en el mes siguiente al periodo (junto con las declaraciones del periodo) */
function cuotaDelPeriodo(f,per){
  if(f.estado!=="vigente")return null;const mp=perMas(per,1);const k=mesesEntre(f.primera_cuota,mp)+1;
  if(k<1||k>+f.cuotas||k<=+f.cuotas_pagadas_antes)return null;return {k,vence:ultimoHabil(mp),monto:r2c(+f.cuota_monto)};
}
const itemCuota=(f,cu)=>({grupo:"otros",nombre:`${nombreFracc(f)} · cuota ${cu.k} de ${f.cuotas}`,codigo:"",a_pagar:cu.monto,pagado:0,fecha_pago:null,forma:"",constancia:"",fracc_id:+f.id,cuota:cu.k,vence:cu.vence});
function cuotasVencidas(f){
  if(f.estado!=="vigente")return [];const hoy=hoyISO(),out=[];
  for(let k=+f.cuotas_pagadas_antes+1;k<=+f.cuotas;k++){
    const mp=perMas(f.primera_cuota,k-1),ven=ultimoHabil(mp);if(ven>=hoy)break;
    const c=cumpDe(f.ruc_empresa,perMas(mp,-1));const x=c&&Array.isArray(c.tributos)?c.tributos.find(t=>+t.fracc_id===+f.id&&+t.cuota===k):null;
    if(!x||nN(x.pagado)+0.005<nN(x.a_pagar))out.push({k,ven});
  }
  return out;
}
/* ---- Tributos del mes (PDT 621, PDT 601 y otros) ---- */
const esIgv=it=>it.grupo==="621"&&(it.codigo==="1011"||/^IGV$/i.test(String(it.nombre||"").trim()));
function itemsDe(c,ruc,per){
  ruc=ruc||(c&&c.ruc_empresa);per=per||(c&&c.periodo);let it=[];
  if(c&&Array.isArray(c.tributos)&&c.tributos.length)it=c.tributos.map(x=>({...x}));
  else if(c){
    if(nN(c.igv_pagar)||nN(c.igv_pagado))it.push({grupo:"621",nombre:"IGV",codigo:"1011",a_pagar:nN(c.igv_pagar),pagado:nN(c.igv_pagado)});
    if(nN(c.renta_pagar)||nN(c.renta_pagado))it.push({grupo:"621",nombre:"Renta (pago a cuenta)",codigo:"",a_pagar:nN(c.renta_pagar),pagado:nN(c.renta_pagado)});
    if(nN(c.planilla_pagar)||nN(c.planilla_pagado))it.push({grupo:"601",nombre:"Planilla (EsSalud, ONP, renta de 5.ª)",codigo:"",a_pagar:nN(c.planilla_pagar),pagado:nN(c.planilla_pagado)});
  }
  if(c&&c.pdt601_estado==="no_aplica")it=it.filter(x=>x.grupo!=="601");
  if(ruc&&per)for(const f of fraccDe(ruc)){const cu=cuotaDelPeriodo(f,per);if(cu&&!it.some(x=>+x.fracc_id===+f.id&&+x.cuota===cu.k))it.push({...itemCuota(f,cu),virtual:true})}
  return it;
}
pagosDe=function(c,ruc,per){
  const items=itemsDe(c,ruc,per);let pagar=0,pagado=0,pendTotal=0,igvPost=0;const porGrupo={"621":0,"601":0,otros:0};
  for(const x of items){const a=nN(x.a_pagar),p=nN(x.pagado),f=Math.max(0,r2c(a-p));pagar+=a;pagado+=p;pendTotal+=f;porGrupo[x.grupo]=(porGrupo[x.grupo]||0)+f;if(c&&c.igv_justo&&esIgv(x))igvPost+=f}
  pagar=r2c(pagar);pagado=r2c(pagado);pendTotal=r2c(pendTotal);igvPost=r2c(igvPost);porGrupo["621"]=Math.max(0,r2c(porGrupo["621"]-igvPost));
  return {pagar,pagado,igvPost,pendTotal,pend:Math.max(0,r2c(pendTotal-igvPost)),porGrupo,items};
};
function sinPlanilla(e,c){
  if(c&&c.pdt601_estado==="declarado")return false;
  if(c&&(c.pdt601_estado==="no_aplica"||c.sin_plame))return true;
  return !!(e&&e.conTrab===false&&!(c&&itemsDe(c).some(x=>x.grupo==="601"&&nN(x.a_pagar)>0)));
}
/* ---- Avance del mes en 7 pasos ---- */
const P7=[["cliente","Cliente"],["ventas","Ventas"],["compras","Compras"],["liq","Liquidación"],["plame","PLAME"],["pdt","PDT 621"],["pago","Pago"]];
const P7_TXT={listo:"hecho",curso:"en curso",pendiente:"pendiente",vencido:"vencido",na:"no aplica"};
function pasos7(e,per){
  const ruc=e.ruc,c=cumpDe(ruc,per),ps=pasosDe(ruc,per),x=DB.exportaciones.find(z=>z.ruc===ruc&&z.periodo===per),ven=vencimiento(ruc,per),P=pagosDe(c,ruc,per);
  const dec=!!(c&&c.pdt_estado==="declarado"),sp=sinPlanilla(e,c),d601=!!(c&&c.pdt601_estado==="declarado")||!!(x&&x.estado==="declarado");
  const venc=!!(ven&&diasHasta(ven)<0);
  const m=(p,hecho)=>p.estado==="listo"||hecho?"listo":p.estado==="alertas"?"curso":"pendiente";
  const progreso=ps.slice(0,4).some(p=>p.estado!=="pendiente")||dec||d601;
  const st={cliente:c&&c.espera?"curso":(progreso||c)?"listo":"pendiente",ventas:m(ps[1],dec),compras:m(ps[2],dec),
    liq:sp?"na":m(ps[0],d601),plame:sp?"na":d601?"listo":x?"curso":"pendiente",pdt:dec?"listo":venc?"vencido":"pendiente",
    pago:P.pagar<0.005?(dec&&(sp||d601)?"listo":"pendiente"):P.pend<0.005?"listo":P.pagado>0.004?"curso":venc?"vencido":"pendiente"};
  return {st,c,P,dec,sp,d601,ven,venc,x};
}
function diasPedido(c){if(!c||!c.pedido_en)return null;const d=new Date(c.pedido_en);return isNaN(d)?null:Math.max(0,-diasHasta(isoLocal(d)))}
function faltaDe(e,per,R){
  R=R||pasos7(e,per);const {st,c,P}=R;
  if(st.cliente==="curso"){const d=diasPedido(c);return {cls:d!=null&&d>5?"bad":"warn",txt:`${c.espera_nota||"Esperando información del cliente"}${d!=null?` · pedido hace ${d} día${d===1?"":"s"}`:""}`}}
  const T={cliente:["Pedir la información del mes"],ventas:["Validar ventas","Revisar alertas de ventas"],compras:["Validar compras","Revisar alertas de compras"],liq:["Cargar la liquidación de planilla","Revisar alertas de la liquidación"],plame:["Generar el PLAME","Declarar el PLAME (PDT 601)"],pdt:["Presentar el PDT 621"]};
  for(const [k] of P7){const s=st[k];if(s==="listo"||s==="na")continue;
    if(k==="pago"){const g=P.porGrupo;const det=[["621","PDT 621"],["601","PLAME"],["otros","otros"]].filter(([z])=>g[z]>0.004).map(([z,n])=>`${n} S/ ${money(g[z])}`).join(" · ");
      return {cls:s==="vencido"?"bad":"warn",txt:`Pagar S/ ${money(P.pend)}${det?` (${det})`:""}`}}
    if(k==="pdt"&&s==="vencido")return {cls:"bad",txt:"PDT 621 vencido: presentarlo hoy"};
    return {cls:R.venc&&!R.dec?"bad":"warn",txt:T[k][s==="curso"?1:0]||T[k][0]};
  }
  return {cls:"ok",txt:P.igvPost>0.004?`Cerrado · IGV postergado S/ ${money(P.igvPost)} (${igvJustoCorto(e.ruc,per)})`:`Cerrado${c&&c.fecha_pago?` · pagado el ${fechaCorta(c.fecha_pago)}`:""}`};
}
estadoMes=function(ruc,per){
  const e=empDe(ruc);if(!e)return {k:"espera",cls:"muted",txt:"Esperando al cliente",falta:"Información del mes",fcls:"warn"};
  const R=pasos7(e,per),st=R.st,F=faltaDe(e,per,R),ok=k=>st[k]==="listo"||st[k]==="na";let o;
  if(P7.every(([k])=>ok(k)))o={k:"cerrado",cls:"ok",txt:"Cerrado"};
  else if(R.dec)o=!ok("pago")?{k:"pagar",cls:"warn",txt:"Declarado, falta pagar"}:{k:"plame",cls:"warn",txt:"Declarado, falta PLAME"};
  else if(st.cliente==="curso")o={k:"espera",cls:"muted",txt:"Esperando al cliente"};
  else if(R.venc)o={k:"vencido",cls:"bad",txt:"Vencido sin declarar"};
  else if(ok("ventas")&&ok("compras")&&ok("liq"))o={k:"listo",cls:"warn",txt:"Listo para declarar"};
  else if(st.cliente==="listo")o={k:"proceso",cls:"info",txt:"En proceso"};
  else o={k:"inicio",cls:"muted",txt:"Sin empezar"};
  return {...o,falta:F.txt,fcls:F.cls,R};
};
const franja=st=>st.k==="cerrado"?"ok":st.k==="vencido"||st.fcls==="bad"?"bad":st.k==="inicio"?"muted":"warn";
/* ---- Alertas: límites del régimen, saldos y cuotas vencidas ---- */
function alertasEmp(e,per){
  const out=[];if(!e)return out;const c=cumpDe(e.ruc,per);
  for(const f of fraccDe(e.ruc)){const v=cuotasVencidas(f);if(v.length)out.push({cls:v.length>=2?"bad":"warn",txt:`${nombreFracc(f)}: ${v.length} cuota${v.length===1?"":"s"} vencida${v.length===1?"":"s"} sin pagar (${v.map(x=>x.k).join(", ")}).${v.length>=2?" Riesgo de perder el fraccionamiento: revisa las causales de tu resolución.":""}`})}
  const y=per.slice(0,4);let acum=0,meses=0;for(let m=1;m<=+per.slice(4);m++){const r=cumpDe(e.ruc,`${y}${p2(m)}`);if(r&&r.ventas!=null){acum+=nN(r.ventas);meses++}}acum=r2c(acum);
  const uit=+paramVig("uit",per)||0;
  const tope=(t,lim,txt)=>{if(!lim||!meses)return;const p=acum/lim*100;if(p>=80)out.push({cls:p>=100?"bad":"warn",txt:`Ventas de ${y} (${meses} mes${meses===1?"":"es"}): S/ ${money(acum)}, el ${Math.round(p)} % del tope del ${t} (${txt}).`})};
  if(e.regimen==="mype"){tope("MYPE Tributario",uit*1700,`1,700 UIT = S/ ${money(uit*1700)}`);if(uit&&acum>uit*300)out.push({cls:"info",txt:`Ventas del año sobre 300 UIT (S/ ${money(uit*300)}): el pago a cuenta deja de ser 1 % y pasa al coeficiente o al 1.5 %.`})}
  if(e.regimen==="rer")tope("RER",525000,"S/ 525,000 al año");
  if(e.regimen==="nrus"&&c&&nN(c.ventas)>8000)out.push({cls:"bad",txt:`Ventas del mes S/ ${money(c.ventas)}: superan S/ 8,000, el máximo mensual del Nuevo RUS.`});
  if(c){const rt=pagosDe(c,e.ruc,per).items.find(x=>x.grupo==="621"&&!esIgv(x)&&/renta/i.test(x.nombre));if(rt&&nN(c.ventas)>0&&nN(rt.a_pagar)>0)out.push({cls:"info",txt:`Pago a cuenta de renta: ${pctTxt(nN(rt.a_pagar)/nN(c.ventas)*100)} % de las ventas del mes.`})}
  if(c&&nN(c.saldo_favor_igv)>0){const prev=[1,2,3].map(n=>{const r=cumpDe(e.ruc,perMas(per,-n));return r?nN(r.saldo_favor_igv):0});const crece=prev.every(v=>v>0)&&nN(c.saldo_favor_igv)>prev[0]&&prev[0]>prev[1]&&prev[1]>prev[2];
    out.push({cls:crece?"warn":"info",txt:`Saldo a favor de IGV: S/ ${money(c.saldo_favor_igv)}.${crece?" Crece hace 3 meses seguidos: revisa por qué se acumula.":""}`})}
  if(c&&nN(c.saldo_detracciones)>0)out.push({cls:"info",txt:`Saldo en la cuenta de detracciones: S/ ${money(c.saldo_detracciones)} (puede usarse para pagar tributos).`});
  return out;
}
filasCartera=function(per){
  return DB.empresas.filter(e=>e.activa).map(e=>{const c=cumpDe(e.ruc,per),ven=vencimiento(e.ruc,per),st=estadoMes(e.ruc,per),P=st.R?st.R.P:pagosDe(c,e.ruc,per);
    return {e,c,ven,st,P,dec:!!(c&&c.pdt_estado==="declarado"),al:alertasEmp(e,per),fr:fraccDe(e.ruc).map(f=>cuotaDelPeriodo(f,per)).filter(Boolean)}});
};
/* ---- Inicio ---- */
Object.assign(INI,{filtro:"todas",resp:"todas",orden:"vence"});
function filtrarResp(F){
  const yo=String(DB.user&&DB.user.email||"").toLowerCase();
  if(INI.resp==="mias")return F.filter(f=>(f.e.responsable||"").toLowerCase()===yo);
  if(INI.resp==="sin")return F.filter(f=>!f.e.responsable);
  if(INI.resp!=="todas")return F.filter(f=>(f.e.responsable||"").toLowerCase()===INI.resp);
  return F;
}
const FILTROS={declarar:f=>!f.dec,urgentes:f=>!f.dec&&f.ven&&diasHasta(f.ven)<=3,pagar:f=>f.P.pend>0.004,igvjusto:f=>f.c&&f.c.igv_justo,espera:f=>f.st.k==="espera",inicio:f=>f.st.k==="inicio",fracc:f=>f.fr.length>0,alertas:f=>f.al.some(a=>a.cls!=="info"),cerradas:f=>f.st.k==="cerrado"};
function pctPagado(P){const base=r2c(P.pagar-P.igvPost);return base>0.004?Math.min(100,P.pagado/base*100):100}
function celdaTributos(f){
  const {P,dec}=f;if(P.pagar<0.005)return `<span class="note">${dec?"Sin monto a pagar":"Sin registrar"}</span>`;
  const p=pctPagado(P);
  return `<b class="mono">S/ ${money(P.pagar)}</b><div class="pbar" role="img" aria-label="Pagado ${Math.round(p)} %"><i style="width:${p.toFixed(1)}%" class="${P.pend<0.005?"ok":p>0?"warn":"bad"}"></i></div>
    <div class="note">${P.pend<0.005?(P.igvPost>0.004?"pagado · IGV postergado":"pagado"):`${p>0?`pagado ${Math.round(p)} % · `:""}falta S/ ${money(P.pend)}`}</div>`;
}
function barraPasos(e,st){
  const R=st.R;if(!R)return "";
  return `<div class="p7s">${P7.map(([k,n])=>{const s=R.st[k];const t=`${n}: ${P7_TXT[s]}`;return `<button type="button" class="p7 s-${s}" data-p7="${k}" data-ruc="${e.ruc}" title="${escH(t)}" aria-label="${escH(t)}"></button>`}).join("")}</div>`;
}
function filaInicio(f,per,conVence){
  const {e,c,st,al}=f;const ab=V11.abiertos.has(e.ruc);const alw=al.filter(a=>a.cls!=="info");
  const chips=[c&&c.igv_justo?`<span class="chip ok mini" title="El IGV de este periodo se paga ${escH(igvJustoTxt(e.ruc,per))}">IGV Justo</span>`:"",
    e.responsable?`<span class="resp-ini" title="Responsable: ${escH(e.responsable)}">${escH(inicialesResp(e.responsable))}</span>`:"",
    alw.length?`<span class="chip ${alw.some(a=>a.cls==="bad")?"bad":"warn"} mini" title="${escH(alw.map(a=>a.txt).join("\n"))}">${alw.length} alerta${alw.length===1?"":"s"}</span>`:""].join("");
  const [pc,pt]=plazoTxt(f.ven,f.dec);
  const lbl=!c?"Registrar":st.k==="cerrado"?"Ver":"Editar";
  return `<tr class="in-row fr-${franja(st)}${ab?" abierta":""}" data-emp="${e.ruc}" tabindex="0" aria-expanded="${ab}">
    <td data-l="Empresa" class="wrap"><div class="in-emp"><b>${escH(e.nombre)}</b><div class="in-sub"><span class="mono">${e.ruc}</span>${chips}</div>${conVence?`<div class="note">vence ${f.ven?escH(fechaCorta(f.ven)):"—"} · <span class="v-${pc}">${escH(pt)}</span></div>`:""}</div></td>
    <td data-l="Avance" class="wrap">${barraPasos(e,st)}<div class="p7-falta v-${st.fcls}">${escH(st.falta)}</div></td>
    <td data-l="Tributos">${celdaTributos(f)}</td>
    <td class="acc"><button type="button" class="btn ghost sm" data-cump="${e.ruc}"${DB.v10?"":" disabled title=\"Ejecuta supabase_actualizacion_v10.sql\""}>${lbl}</button></td></tr>
    ${ab?`<tr class="in-det"><td colspan="4">${detalleHtml(f,per)}</td></tr>`:""}`;
}
renderInicio=function(){
  if(!DB.user||!q("#inTabla"))return;
  const per=periodoPanel();q("#inTitulo").textContent=`Inicio · ${perLabel(per)}`;
  q("#inV10").hidden=!!DB.v10;q("#inV11").hidden=!DB.v10||!!DB.v11;
  const todo=filasCartera(per),F=filtrarResp(todo);
  const porDec=F.filter(FILTROS.declarar),urg=F.filter(FILTROS.urgentes),venc=urg.filter(f=>diasHasta(f.ven)<0);
  const pend=r2c(F.reduce((s,f)=>s+f.P.pend,0)),post=r2c(F.reduce((s,f)=>s+f.P.igvPost,0)),esp=F.filter(FILTROS.espera);
  const cu=F.flatMap(f=>f.P.items.filter(x=>x.fracc_id));const cuPend=cu.filter(x=>nN(x.pagado)+0.005<nN(x.a_pagar));
  const prox=porDec.filter(f=>f.ven&&diasHasta(f.ven)>3).sort((a,b)=>a.ven.localeCompare(b.ven))[0];const nProx=prox?porDec.filter(f=>f.ven===prox.ven).length:0;
  const espLargo=esp.filter(f=>(diasPedido(f.c)||0)>5).length;
  const card=(k,t,v,s,cl)=>`<button type="button" class="in-kpi${cl?" "+cl:""}${INI.filtro===k?" activo":""}" data-inf="${k}" aria-pressed="${INI.filtro===k}"><span>${t}</span><b>${v}</b><small>${s}</small></button>`;
  q("#inKpis").innerHTML=card("declarar","Por declarar",porDec.length,`de ${F.length} empresa${F.length===1?"":"s"}`)
    +card("urgentes","Vencen en 3 días o menos",urg.length,urg.length?(venc.length?`${venc.length} ya vencida${venc.length===1?"":"s"}`:"revisar hoy"):prox?`próximo: ${fechaCorta(prox.ven)} (${nProx} empresa${nProx===1?"":"s"})`:"sin vencimientos cercanos",urg.length?"bad":"ok")
    +card("pagar","Por pagar (621 + 601 + otros)",`S/ ${money(pend)}`,post>0.004?`S/ ${money(post)} de IGV postergado`:"según lo registrado",pend>0.004?"warn":"")
    +card("espera","Esperando al cliente",esp.length,espLargo?`${espLargo} con pedido de más de 5 días`:`${F.filter(f=>f.st.k==="inicio").length} sin empezar`,espLargo?"bad":esp.length?"warn":"")
    +card("fracc","Cuotas de fraccionamiento",cu.length,cu.length?`${cuPend.length} por pagar · S/ ${money(cuPend.reduce((s,x)=>s+nN(x.a_pagar)-nN(x.pagado),0))}`:"sin cuotas este mes",cuPend.length?"warn":"");
  q("#inFiltro").value=INI.filtro;
  /* responsables y carga de trabajo */
  const eq=equipo(),rs=q("#inResp");const opts=`<option value="todas">Todo el equipo</option><option value="mias">Mis empresas</option>${eq.map(x=>`<option value="${escH(x)}">${escH(nomCorto(x)||x)}</option>`).join("")}<option value="sin">Sin responsable</option>`;
  if(rs.dataset.o!==opts){rs.innerHTML=opts;rs.dataset.o=opts}rs.value=INI.resp;if(rs.value!==INI.resp){INI.resp="todas";rs.value="todas"}
  const conResp=todo.filter(f=>f.e.responsable);
  q("#inCarga").hidden=!conResp.length;
  if(conResp.length){const g=new Map();for(const f of todo){const k=(f.e.responsable||"").toLowerCase();if(!g.has(k))g.set(k,[]);g.get(k).push(f)}
    q("#inCarga").innerHTML=`<span class="note">Carga del equipo:</span>${[...g.entries()].sort((a,b)=>(a[0]==="")-(b[0]==="")||b[1].length-a[1].length).map(([k,L])=>`<button type="button" class="carga" data-inresp="${escH(k||"sin")}"${(INI.resp===(k||"sin"))?' aria-pressed="true"':""}><b>${escH(k?nomCorto(k)||k:"Sin responsable")}</b> ${L.length} empresa${L.length===1?"":"s"} · ${L.filter(f=>!f.dec).length} por declarar</button>`).join("")}`}
  /* lista */
  let L=INI.filtro!=="todas"&&FILTROS[INI.filtro]?F.filter(FILTROS[INI.filtro]):F.slice();
  const porNombre=(a,b)=>a.e.nombre.localeCompare(b.e.nombre);
  q("#inCumpNota").textContent=`${L.length} de ${todo.length} empresa(s)${REF.cronograma.some(c=>c.periodo===per)?"":" · este periodo no tiene fechas en Tablas SUNAT"}`;
  let html="";
  if(INI.orden==="vence"){
    const G=new Map();for(const f of L){const k=f.ven||"";if(!G.has(k))G.set(k,[]);G.get(k).push(f)}
    for(const k of [...G.keys()].sort((a,b)=>(a===""?"9":a).localeCompare(b===""?"9":b))){
      const g=G.get(k).sort((a,b)=>(a.st.k==="cerrado")-(b.st.k==="cerrado")||porNombre(a,b));const nd=g.filter(f=>f.dec).length;
      const digs=[...new Set(g.map(f=>f.e.ruc.slice(-1)))].sort().join(", ");
      const [pc,pt]=plazoTxt(k||null,nd===g.length);
      const dia=k?DIA_CORTO[new Date(k+"T12:00:00").getDay()]:"";
      html+=`<tr class="in-grp"><td colspan="4"><div><span><b>${k?`Vence ${dia} ${escH(fechaCorta(k))}`:"Sin fecha de vencimiento"}</b>${k?` · <span class="v-${pc}">${escH(pt)}</span>`:""}${digs?` · dígito${digs.length>1?"s":""} ${escH(digs)}`:""}</span><span>${g.length} empresa${g.length===1?"":"s"}${nd?` · ${nd} declarada${nd===1?"":"s"}`:""}</span></div></td></tr>`
        +g.map(f=>filaInicio(f,per,false)).join("");
    }
  }else{
    const ORD=["vencido","pagar","plame","listo","proceso","espera","inicio","cerrado"];
    L.sort(INI.orden==="monto"?(a,b)=>(b.P.pend-a.P.pend)||porNombre(a,b):INI.orden==="estado"?(a,b)=>ORD.indexOf(a.st.k)-ORD.indexOf(b.st.k)||porNombre(a,b):porNombre);
    html=L.map(f=>filaInicio(f,per,true)).join("");
  }
  q("#inTabla").innerHTML=html||`<tr class="empty-row"><td colspan="4">No hay empresas con este filtro.</td></tr>`;
  for(const ruc of V11.abiertos)if(q(`#aud-${ruc}`))cargarAud(ruc);
  renderVencimientos();
};
/* ---- Detalle de la empresa (al hacer clic en la fila) ---- */
const chipPago=x=>{const a=nN(x.a_pagar),p=nN(x.pagado);return a<0.005&&p<0.005?'<span class="note">—</span>':p+0.005>=a?'<span class="chip ok mini">Pagado</span>':p>0.004?'<span class="chip warn mini">Parcial</span>':'<span class="chip bad mini">Pendiente</span>'};
const btnConst=p=>p?`<button type="button" class="linkbtn" data-verconst="${escH(p)}">Constancia</button>`:"";
function detalleHtml(f,per){
  const {e,c,P,al}=f;const sp=f.st.R?f.st.R.sp:false;
  const pdt=(n,est,fe,or,cp)=>`<li><b>${n}:</b> ${est==="declarado"?`declarado${fe?` el ${escH(fechaCorta(fe))}`:""}${or?` · N.° ${escH(or)}`:""}`:est==="no_aplica"?"no aplica este mes":"pendiente"} ${btnConst(cp)}</li>`;
  const filas=P.items.map(x=>`<tr><td class="wrap">${escH(x.nombre)}${x.codigo?` <span class="cod">${escH(x.codigo)}</span>`:""}${x.virtual?' <span class="note">(sin registrar)</span>':""}${c&&c.igv_justo&&esIgv(x)?' <span class="chip ok mini">IGV Justo</span>':""}</td><td class="num">${money(x.a_pagar)}</td><td class="num">${money(x.pagado)}</td><td>${chipPago(x)} ${btnConst(x.constancia)}</td></tr>`).join("");
  const fr=fraccDe(e.ruc);
  const si=v=>v?"Sí":"No";
  return `<div class="det">
    <section><h3>Tributos de ${escH(perLabel(per).toLowerCase())}</h3>
      <ul class="det-l">${pdt("PDT 621",c?c.pdt_estado:"pendiente",c&&c.pdt_fecha,c&&c.pdt_orden,c&&c.pdt_constancia)}${pdt("PDT 601 (PLAME)",c?(sp?"no_aplica":c.pdt601_estado):(sp?"no_aplica":"pendiente"),c&&c.pdt601_fecha,c&&c.pdt601_orden,c&&c.pdt601_constancia)}</ul>
      ${filas?`<table class="det-t"><thead><tr><th>Tributo</th><th class="num">A pagar</th><th class="num">Pagado</th><th></th></tr></thead><tbody>${filas}</tbody></table>`:'<p class="note">Aún no hay tributos registrados.</p>'}
      <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn sm" data-cump="${e.ruc}"${DB.v10?"":" disabled"}>${c?"Editar declaración y pago":"Registrar declaración y pago"}</button></div></section>
    <section><h3>Ficha de la empresa</h3>
      <dl class="det-d"><dt>Régimen</dt><dd>${escH(REG_TXT[e.regimen||""])}</dd><dt>Trabajadores</dt><dd>${si(e.conTrab!==false)}${e.remype?" · REMYPE":""}</dd>
      <dt>Agente</dt><dd>${[e.agRet?"de retención":"",e.agPer?"de percepción":""].filter(Boolean).join(" y ")||"No"}</dd><dt>IGV Justo</dt><dd>${si(e.igvJusto)}</dd>
      <dt>Responsable</dt><dd>${e.responsable?escH(e.responsable):'<span class="note">Sin asignar</span>'}</dd>
      <dt>Contacto</dt><dd>${[e.cNombre,e.cCorreo,e.cTel].filter(Boolean).map(escH).join(" · ")||'<span class="note">Sin datos</span>'}</dd></dl>
      ${c&&c.pedido_en?`<p class="note">Último pedido de información: ${escH(fechaHora(c.pedido_en))}${c.espera?" · esperando respuesta":" · recibido"}</p>`:""}
      <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost sm" data-ficha="${e.ruc}">Editar ficha</button><button type="button" class="btn ghost sm" data-pedido="${e.ruc}"${DB.v11?"":" disabled"}>Pedir información</button>${c&&c.espera?`<button type="button" class="btn ghost sm" data-recibi="${e.ruc}">Recibí la información</button>`:""}</div></section>
    <section><h3>Alertas y fraccionamientos</h3>
      ${al.length?`<ul class="det-al">${al.map(a=>`<li class="v-${a.cls==="info"?"muted":a.cls}">${escH(a.txt)}</li>`).join("")}</ul>`:'<p class="note">Sin alertas.</p>'}
      ${fr.length?`<ul class="det-l">${fr.map(x=>{const cu=cuotaDelPeriodo(x,per);return `<li><b>${escH(nombreFracc(x))}</b> · ${x.cuotas} cuotas de S/ ${money(x.cuota_monto)} · ${x.estado==="vigente"?(cu?`cuota ${cu.k} de ${x.cuotas} vence el ${escH(fechaCorta(cu.vence))}`:"sin cuota este mes"):escH(x.estado)} <button type="button" class="linkbtn" data-fracc="${x.id}">Editar</button></li>`}).join("")}</ul>`:""}
      <button type="button" class="btn ghost sm" data-fraccnuevo="${e.ruc}"${DB.v11?"":" disabled"}>Registrar fraccionamiento</button></section>
    <section class="det-pie"><div><h3>Últimos cambios</h3><div class="det-aud" id="aud-${e.ruc}"><span class="note">Cargando…</span></div></div>
      <div class="det-cli"><button type="button" class="btn ghost sm" data-vistacli="${e.ruc}">Vista para el cliente</button><p class="note">Descarga una página de solo lectura con el estado del mes, los tributos y los vencimientos, para enviarla al cliente.</p></div></section>
  </div>`;
}
/* ---- Registro de cambios ---- */
const CAMPO_TXT={pdt_estado:"PDT 621",pdt_fecha:"fecha del PDT 621",pdt_orden:"N.° de orden del 621",pdt601_estado:"PDT 601",pdt601_fecha:"fecha del PDT 601",pdt601_orden:"N.° de orden del 601",tributos:"tributos del mes",igv_justo:"IGV Justo",ventas:"ventas",compras:"compras",
  espera:"esperando al cliente",espera_nota:"lo que falta",fecha_pago:"fecha de pago",saldo_favor_igv:"saldo a favor de IGV",saldo_detracciones:"saldo de detracciones",pedido_en:"pedido al cliente",informe_texto:"texto del informe",detracciones:"detracciones",deuda_sunat:"deudas con SUNAT",
  pdt_constancia:"constancia del 621",pdt601_constancia:"constancia del 601",monto:"honorario",rhe:"recibo por honorarios",estado:"estado",fecha_emision:"fecha de emisión",cuotas:"cuotas",cuota_monto:"cuota",primera_cuota:"primera cuota",resolucion:"resolución",
  regimen:"régimen",con_trabajadores:"trabajadores",responsable:"responsable",nombre:"razón social",activa:"activa",color:"color",contacto_correo:"correo del contacto",contacto_telefono:"teléfono del contacto",contacto_nombre:"contacto",agente_retencion:"agente de retención",agente_percepcion:"agente de percepción",remype:"REMYPE"};
const AUD_OMITIR=new Set(["igv_pagar","igv_pagado","renta_pagar","renta_pagado","planilla_pagar","planilla_pagado","sin_plame","pedido_texto","logo_path","alias","jornada_lv","jornada_sab","base31","regla_bruto_vac","ruc_empresa","periodo","ruc","cuotas_pagadas_antes","nota","tipo","deuda_total"]);
const TABLA_TXT={cumplimiento:"Declaración y pago",fraccionamientos:"Fraccionamiento",honorarios:"Honorarios",empresas:"Ficha"};
function valTxt(k,v){if(v==null||v==="")return "—";if(v===true)return "sí";if(v===false)return "no";if(Array.isArray(v))return `${v.length} fila${v.length===1?"":"s"}`;if(typeof v==="object")return "…";
  if(/estado$/.test(k))return {declarado:"declarado",pendiente:"pendiente",no_aplica:"no aplica",pagado:"pagado",vigente:"vigente",cancelado:"cancelado",perdido:"perdido",no_cobra:"no se cobra"}[v]||String(v);
  if(k==="regimen")return REG_TXT[v]||String(v);if(k==="pedido_en")return fechaHora(v);if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return fechaCorta(String(v));return String(v).slice(0,40)}
function audHtml(rows){
  if(!rows.length)return '<span class="note">Sin cambios registrados todavía.</span>';
  return `<ul class="det-aud-l">${rows.map(r=>{const cs=Object.entries(r.cambios||{}).filter(([k])=>!AUD_OMITIR.has(k));
    const det=r.accion==="quitar"?"quitado":cs.slice(0,4).map(([k,[a,b]])=>k==="tributos"?"tributos del mes actualizados":r.accion==="insertar"?`${CAMPO_TXT[k]||k}: ${valTxt(k,b)}`:`${CAMPO_TXT[k]||k}: ${valTxt(k,a)} → ${valTxt(k,b)}`).join(" · ")+(cs.length>4?` · y ${cs.length-4} más`:"");
    return `<li><span class="note">${escH(fechaHora(r.cuando))} · ${escH(nomCorto(r.usuario_email)||r.usuario_email||"—")}</span> <b>${escH(TABLA_TXT[r.tabla]||r.tabla)}${r.periodo?` ${escH(perLabel(r.periodo).toLowerCase())}`:""}</b>${det?`: ${escH(det)}`:""}</li>`}).join("")}</ul>`;
}
async function cargarAud(ruc,forzar){
  const el=q(`#aud-${ruc}`);if(!el)return;
  if(!DB.v11){el.innerHTML='<span class="note">Disponible al ejecutar supabase_actualizacion_v11.sql.</span>';return}
  if(V11.aud.has(ruc)&&!forzar){el.innerHTML=audHtml(V11.aud.get(ruc));return}
  const {data,error}=await sb.from("auditoria").select("*").eq("ruc_empresa",ruc).order("cuando",{ascending:false}).limit(8);
  const el2=q(`#aud-${ruc}`);if(!el2)return;
  if(error){el2.innerHTML=`<span class="note">${escH(mensajeError(error))}</span>`;return}
  V11.aud.set(ruc,data||[]);el2.innerHTML=audHtml(data||[]);
}
const olvidarAud=ruc=>{V11.aud.delete(ruc)};
/* ---- Pedido de información al cliente ---- */
let PED=null;
function textoPedido(e,per){
  const R=pasos7(e,per),st=R.st,L=[];
  if(st.ventas!=="listo")L.push("Comprobantes o registro de ventas del mes (facturas, boletas y notas de crédito)");
  if(st.compras!=="listo")L.push("Comprobantes o registro de compras del mes");
  if(st.liq==="pendiente"||st.liq==="curso")L.push("Planilla del mes: ingresos y ceses, horas extras, faltas, adelantos y descuentos");
  L.push("Estados de cuenta bancarios del mes");
  return `${e.cNombre?`Hola, ${e.cNombre}:`:"Hola:"}\n\nPara cerrar ${perLabel(per).toLowerCase()} de ${e.nombre} (RUC ${e.ruc}) necesitamos:\n${L.map(x=>"• "+x).join("\n")}\n\n${R.ven?`La declaración vence el ${fechaLarga(R.ven)}; te agradeceremos enviarlo lo antes posible.\n\n`:""}Gracias,\nINORDER · Equipo contable`;
}
const resumenPedido=t=>{const s=[];if(/ventas/i.test(t))s.push("ventas");if(/compras/i.test(t))s.push("compras");if(/planilla/i.test(t))s.push("planilla");if(/bancarios/i.test(t))s.push("bancos");return `Información del mes: ${s.join(", ")||"pedida"}`.slice(0,120)};
const telWsp=t=>{let d=String(t||"").replace(/\D/g,"");if(d.length===9)d="51"+d;return d.length>=11?d:""};
function abrirUrl(u){if(window.__abrirUrl)return window.__abrirUrl(u);const a=document.createElement("a");a.href=u;a.target="_blank";a.rel="noopener";document.body.appendChild(a);a.click();a.remove()}
function abrirPedido(ruc,per){
  if(!DB.v11){aviso("Ejecuta supabase_actualizacion_v11.sql en Supabase para registrar los pedidos");return}
  const e=empDe(ruc);if(!e)return;per=per||periodoPanel();PED={ruc,per};
  q("#pdTitulo").textContent=`Pedir información · ${e.nombre}`;
  q("#pdPara").innerHTML=[e.cNombre?`<b>${escH(e.cNombre)}</b>`:"",e.cCorreo?escH(e.cCorreo):"",e.cTel?escH(e.cTel):""].filter(Boolean).join(" · ")||'<span class="note">Sin contacto: agrégalo en «Editar ficha» para abrir el correo o WhatsApp directamente.</span>';
  q("#pdTexto").value=textoPedido(e,per);
  q("#pdCorreo").disabled=!e.cCorreo;q("#pdWsp").disabled=!telWsp(e.cTel);q("#pdErr").hidden=true;
  q("#dlgPedido").showModal();q("#pdTexto").focus();
}
async function guardarCumpParcial(ruc,per,cambios){
  const fila={ruc_empresa:ruc,periodo:per,...cambios,actualizado_por:DB.user.email||""};
  const {data,error}=await sb.from("cumplimiento").upsert([fila],{onConflict:"ruc_empresa,periodo"}).select();
  if(error){aviso(mensajeError(error));return false}
  CUMP.filas.set(kC(ruc,per),(data&&data[0])||{...cumpDe(ruc,per),...fila});olvidarAud(ruc);return true;
}
async function registrarPedido(como){
  if(!PED)return;const {ruc,per}=PED;const e=empDe(ruc),t=q("#pdTexto").value.trim();if(!t){q("#pdErr").textContent="Escribe el mensaje.";q("#pdErr").hidden=false;return}
  if(como==="copiar"){try{await navigator.clipboard.writeText(t)}catch(err){q("#pdTexto").select();try{document.execCommand("copy")}catch(e2){}}}
  if(como==="correo")abrirUrl(`mailto:${encodeURIComponent(e.cCorreo)}?subject=${encodeURIComponent(`Información de ${perLabel(per).toLowerCase()} · ${e.nombre}`)}&body=${encodeURIComponent(t)}`);
  if(como==="wsp")abrirUrl(`https://wa.me/${telWsp(e.cTel)}?text=${encodeURIComponent(t)}`);
  const ok=await guardarCumpParcial(ruc,per,{espera:true,espera_nota:resumenPedido(t),pedido_en:new Date().toISOString(),pedido_texto:t.slice(0,2000)});
  if(!ok)return;q("#dlgPedido").close();aviso(como==="copiar"?"Mensaje copiado; la empresa queda «Esperando al cliente»":"Pedido registrado; la empresa queda «Esperando al cliente»");
  renderInicio();renderCtx();
}
async function recibiInfo(ruc,per){if(await guardarCumpParcial(ruc,per||periodoPanel(),{espera:false,espera_nota:""})){aviso("Listo: información recibida");renderInicio();renderCtx()}}
/* ---- Vista para el cliente (página de solo lectura) ---- */
function vistaCliente(ruc,per){
  const e=empDe(ruc);if(!e)return;per=per||periodoPanel();const c=cumpDe(ruc,per),st=estadoMes(ruc,per),R=st.R,P=R.P,ven=R.ven,col=colorDe(e);
  const fr=fraccDe(ruc).filter(f=>f.estado==="vigente");
  const pasos=P7.map(([k,n])=>`<li class="s-${R.st[k]}"><span></span>${escH(n)}<small>${escH(P7_TXT[R.st[k]])}</small></li>`).join("");
  const filas=P.items.map(x=>`<tr><td>${escH(x.nombre)}${c&&c.igv_justo&&esIgv(x)?" (IGV Justo)":""}</td><td class="n">S/ ${money(x.a_pagar)}</td><td class="n">S/ ${money(x.pagado)}</td><td>${nN(x.pagado)+0.005>=nN(x.a_pagar)?"Pagado":nN(x.pagado)>0?"Parcial":"Pendiente"}</td></tr>`).join("");
  const frases=c&&c.informe_texto&&c.informe_texto.trim()?c.informe_texto.split("\n").filter(s=>s.trim()):frasesInforme(ruc,per);const sig=perMas(per,1),venSig=vencimiento(ruc,sig);
  const html=`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(e.nombre)} · ${escH(perLabel(per))}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1f2933;margin:0;background:#f6f7f8}main{max-width:820px;margin:0 auto;padding:28px 20px}header{border-left:6px solid ${col};background:#fff;padding:18px 20px;border-radius:8px}h1{font-size:1.35rem;margin:0}h2{font-size:1.02rem;margin:22px 0 8px}.sub{color:#5f6b76;font-size:.9rem;margin-top:4px}.box{background:#fff;border-radius:8px;padding:14px 16px}
ol{list-style:none;display:flex;gap:6px;padding:0;margin:0;flex-wrap:wrap}ol li{flex:1;min-width:84px;font-size:.82rem;text-align:center}ol li span{display:block;height:8px;border-radius:4px;background:#dfe3e6;margin-bottom:4px}ol li small{display:block;color:#5f6b76}.s-listo span{background:#1d9e75}.s-curso span{background:#ef9f27}.s-vencido span{background:#e24b4a}.s-na span{background:transparent;border:1px dashed #b3b3b3}
table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{padding:7px 8px;border-bottom:1px solid #e6e9ec;text-align:left}.n{text-align:right;font-variant-numeric:tabular-nums}.tot td{font-weight:600}ul{margin:0;padding-left:20px}li{margin:3px 0}footer{color:#5f6b76;font-size:.8rem;margin-top:24px}.est{display:inline-block;padding:3px 10px;border-radius:99px;background:#eef2f4;font-size:.85rem}</style></head><body><main>
<header><h1>${escH(e.nombre)}</h1><div class="sub">RUC ${e.ruc} · ${escH(perLabel(per))} · <span class="est">${escH(st.txt)}</span></div></header>
<h2>Avance del mes</h2><div class="box"><ol>${pasos}</ol><p class="sub">${escH(st.falta)}</p></div>
<h2>Tributos del mes</h2><div class="box">${filas?`<table><thead><tr><th>Tributo</th><th class="n">A pagar</th><th class="n">Pagado</th><th>Estado</th></tr></thead><tbody>${filas}<tr class="tot"><td>Total</td><td class="n">S/ ${money(P.pagar)}</td><td class="n">S/ ${money(P.pagado)}</td><td>${P.pend<0.005?"Pagado":`Falta S/ ${money(P.pend)}`}</td></tr></tbody></table>`:"<p>Aún no hay tributos registrados para este mes.</p>"}
${c&&c.igv_justo?`<p class="sub">Se acogió al IGV Justo: el IGV de este periodo se paga ${escH(igvJustoTxt(ruc,per).startsWith("con ")?igvJustoTxt(ruc,per):"hasta el "+igvJustoTxt(ruc,per))}.</p>`:""}</div>
<h2>Vencimientos</h2><div class="box"><ul><li>Declaraciones de ${escH(perLabel(per).toLowerCase())}: ${ven?escH(fechaLarga(ven)):"sin fecha"}${c&&c.pdt_estado==="declarado"?" (PDT 621 presentado)":""}</li><li>Declaraciones de ${escH(perLabel(sig).toLowerCase())}: ${venSig?escH(fechaLarga(venSig)):"según el cronograma de SUNAT"}</li>
${fr.map(f=>{const cu=cuotaDelPeriodo(f,per);return cu?`<li>${escH(nombreFracc(f))}: cuota ${cu.k} de ${f.cuotas}, S/ ${money(cu.monto)}, vence el ${escH(fechaLarga(cu.vence))}</li>`:""}).join("")}</ul></div>
${frases.length?`<h2>Resumen</h2><div class="box"><ul>${frases.map(s=>`<li>${escH(s)}</li>`).join("")}</ul></div>`:""}
<footer>Preparado por INORDER · Equipo contable el ${escH(fechaLarga(hoyISO()))}. Documento informativo de solo lectura.</footer></main></body></html>`;
  descargar(new Blob([html],{type:"text/html;charset=utf-8"}),`Resumen_${e.nombre.replace(/[^A-Za-z0-9]+/g,"_").replace(/^_|_$/g,"")}_${per}.html`);
}
/* ---- Ventana «Declaración y pago»: PDT 621, PDT 601 y otros tributos ---- */
let CED=null;
const valIn=v=>{if(v==null||v==="")return "";const n=typeof v==="number"?v:montoTxt(v);return isNaN(n)?String(v):(n?String(r2c(n)):"")};
const numDe=v=>{const t=String(v??"").trim();if(!t)return 0;const n=montoTxt(t);return isNaN(n)?NaN:r2c(n)};
function construirItems(e,c,per){
  let it;
  if(c&&Array.isArray(c.tributos)&&c.tributos.length)it=c.tributos.map(x=>({...x}));
  else{
    it=[];const reg=e.regimen||"general";
    for(const t of V11.catalogo.filter(t=>t.activo&&t.grupo!=="otros").sort((a,b)=>a.orden-b.orden||a.id-b.id)){
      if(t.regimen&&t.regimen!==reg)continue;if(t.aplica==="retencion"&&!e.agRet)continue;if(t.aplica==="percepcion"&&!e.agPer)continue;if(t.aplica==="fraccionamiento")continue;
      if(reg==="nrus"&&t.grupo==="621"&&t.codigo==="1011")continue;
      it.push({grupo:t.grupo,cat_id:+t.id,nombre:t.nombre,codigo:t.codigo,a_pagar:0,pagado:0,fecha_pago:null,forma:"",constancia:""});
    }
    if(c){const ig=it.find(esIgv);if(ig){ig.a_pagar=nN(c.igv_pagar);ig.pagado=nN(c.igv_pagado)}
      const rt=it.find(x=>x.grupo==="621"&&!esIgv(x));if(rt&&(nN(c.renta_pagar)||nN(c.renta_pagado))){rt.a_pagar=nN(c.renta_pagar);rt.pagado=nN(c.renta_pagado)}
      if(nN(c.planilla_pagar)||nN(c.planilla_pagado))it.push({grupo:"601",nombre:"Planilla (registrado antes de la versión 11)",codigo:"",a_pagar:nN(c.planilla_pagar),pagado:nN(c.planilla_pagado),fecha_pago:c.fecha_pago||null,forma:"",constancia:""});
      if(c.fecha_pago)for(const x of it)if(nN(x.pagado)>0&&!x.fecha_pago)x.fecha_pago=c.fecha_pago;
    }
  }
  for(const f of fraccDe(e.ruc)){const cu=cuotaDelPeriodo(f,per);if(cu&&!it.some(x=>+x.fracc_id===+f.id&&+x.cuota===cu.k))it.push(itemCuota(f,cu))}
  return it.map((x,i)=>({...x,a_pagar:valIn(x.a_pagar),pagado:valIn(x.pagado),_k:i+1}));
}
function constHtml(key,path){
  const f=CED.archivos[key];
  const ver=f?`<span class="const-ok" title="Se sube al guardar">${escH(f.name.length>18?f.name.slice(0,15)+"…":f.name)}</span>`:path?`<button type="button" class="linkbtn" data-verconst="${escH(path)}">Ver</button>`:"";
  const quitar=f||path?`<button type="button" class="linkbtn" data-constquitar="${key}" aria-label="Quitar constancia">Quitar</button>`:"";
  return `<span class="const">${ver}${quitar}<label class="linkbtn const-btn">${f||path?"Cambiar":"Adjuntar"}<input type="file" data-constf="${key}" accept="application/pdf,image/png,image/jpeg" hidden></label></span>`;
}
function filaTrib(x){
  const fijo=x.grupo!=="otros"||x.fracc_id;const ij=esIgv(x)&&q("#dcIgvJusto").checked;
  return `<tr data-k="${x._k}">
    <td class="dc-n">${fijo?`${escH(x.nombre)}${x.codigo?` <span class="cod">${escH(x.codigo)}</span>`:""}`:`<input type="text" data-f="nombre" value="${escH(x.nombre||"")}" maxlength="80" placeholder="Nombre del tributo" aria-label="Nombre del tributo">`}${x.vence?`<div class="note">vence el ${escH(fechaCorta(x.vence))}</div>`:""}${ij?'<div><span class="chip ok mini">IGV Justo</span></div>':""}</td>
    <td><input type="text" data-f="a_pagar" value="${escH(x.a_pagar)}" inputmode="decimal" aria-label="A pagar ${escH(x.nombre)}" placeholder="0.00"></td>
    <td><input type="text" data-f="pagado" value="${escH(x.pagado)}" inputmode="decimal" aria-label="Pagado ${escH(x.nombre)}" placeholder="0.00"></td>
    <td><input type="date" data-f="fecha_pago" value="${escH(x.fecha_pago||"")}" aria-label="Fecha de pago ${escH(x.nombre)}"></td>
    <td><select data-f="forma" aria-label="Forma de pago ${escH(x.nombre)}">${Object.entries(FORMA_TXT).map(([v,t])=>`<option value="${v}"${(x.forma||"")===v?" selected":""}>${t}</option>`).join("")}</select></td>
    <td>${constHtml("i"+x._k,x.constancia)}</td>
    <td>${x.grupo==="otros"?`<button type="button" class="x-mini" data-quitarit="${x._k}" aria-label="Quitar ${escH(x.nombre||"fila")}">×</button>`:""}</td></tr>`;
}
function renderCedFilas(){
  if(!CED)return;
  for(const [g,id] of [["621","#dcT621"],["601","#dcT601"],["otros","#dcTotros"]]){const L=CED.items.filter(x=>x.grupo===g);
    q(id).innerHTML=L.length?L.map(filaTrib).join(""):`<tr class="empty-row"><td colspan="7">${g==="otros"?"Sin otros tributos este mes. Usa «Agregar».":"Sin tributos: agrégalos en Tablas SUNAT → Tributos."}</td></tr>`}
  q("#dcConstPdt").innerHTML=constHtml("pdt",CED.const.pdt);q("#dcConst601").innerHTML=constHtml("pdt601",CED.const.pdt601);
}
function leerFilasCed(){
  if(!CED)return;
  qa("#formCump tr[data-k]").forEach(tr=>{const x=CED.items.find(i=>String(i._k)===tr.dataset.k);if(!x)return;tr.querySelectorAll("[data-f]").forEach(inp=>{x[inp.dataset.f]=inp.value})});
}
abrirCump=function(ruc,per){
  if(!DB.v10){aviso("Ejecuta supabase_actualizacion_v10.sql en Supabase para registrar declaraciones y pagos");return}
  if(!DB.v11){aviso("Ejecuta supabase_actualizacion_v11.sql en Supabase para registrar el PDT 601 y los demás tributos");return}
  per=per||periodoPanel();const e=empDe(ruc);if(!e)return;const c=cumpDe(ruc,per);const ven=vencimiento(ruc,per);
  CED={ruc,per,e,items:[],archivos:{},const:{pdt:c?c.pdt_constancia||"":"",pdt601:c?c.pdt601_constancia||"":""},quitarConst:[]};
  q("#dcTitulo").textContent=`Declaración y pago · ${e.nombre}`;
  q("#dcSub").textContent=`${perLabel(per)} · ${REG_TXT[e.regimen||""]}${ven?` · vence el ${fechaLarga(ven)}`:""}`;
  const v=(id,x)=>{q(id).value=x==null?"":x};
  v("#dcEstado",c?c.pdt_estado:"pendiente");v("#dcFecha",c&&c.pdt_fecha||"");v("#dcOrden",c&&c.pdt_orden||"");
  v("#dc601Estado",c&&c.pdt601_estado==="declarado"?"declarado":sinPlanilla(e,c)?"no_aplica":"pendiente");v("#dc601Fecha",c&&c.pdt601_fecha||"");v("#dc601Orden",c&&c.pdt601_orden||"");
  q("#dcIgvJusto").checked=c?!!c.igv_justo:!!e.igvJusto;
  v("#dcVentas",c&&c.ventas!=null?valIn(c.ventas):"");v("#dcCompras",c&&c.compras!=null?valIn(c.compras):"");
  v("#dcSaldoIgv",c&&c.saldo_favor_igv!=null?valIn(c.saldo_favor_igv):"");v("#dcSaldoDetr",c&&c.saldo_detracciones!=null?valIn(c.saldo_detracciones):"");
  v("#dcDetr",c&&c.detracciones||"");v("#dcDeuda",c&&c.deuda_sunat?c.deuda_sunat:fraccDe(ruc).some(f=>f.estado==="vigente")?"fraccionamiento":"");
  q("#dcEspera").checked=!!(c&&c.espera);v("#dcEsperaNota",c&&c.espera_nota||"");
  q("#dcOtroTipo").innerHTML=V11.catalogo.filter(t=>t.activo&&t.grupo==="otros"&&t.aplica!=="fraccionamiento").sort((a,b)=>a.orden-b.orden).map(t=>`<option value="${t.id}">${escH(t.nombre)}</option>`).join("");
  CED.items=construirItems(e,c,per);
  q("#dcErr").hidden=true;renderCedFilas();actualizarDc();q("#dlgCump").showModal();q("#dcEstado").focus();
};
actualizarDc=function(){
  if(!CED)return;leerFilasCed();const {ruc,per}=CED;
  q("#dcFechaBox").hidden=q("#dcEstado").value!=="declarado";
  const e601=q("#dc601Estado").value;q("#dc601FechaBox").hidden=e601!=="declarado";q("#dc601Tabla").hidden=e601==="no_aplica";q("#dc601Na").hidden=e601!=="no_aplica";q("#dc601Traer").hidden=e601==="no_aplica";
  const j=q("#dcIgvJusto").checked;
  q("#dcIgvJustoNota").textContent=j?`El IGV de ${perLabel(per).toLowerCase()} se paga ${igvJustoTxt(ruc,per).startsWith("con ")?igvJustoTxt(ruc,per):"hasta el "+igvJustoTxt(ruc,per)} y no cuenta como deuda del mes. La página no evalúa los requisitos; solo registra que se acogió.`:"";
  qa("#dcT621 tr[data-k]").forEach(tr=>{const x=CED.items.find(i=>String(i._k)===tr.dataset.k);const td=tr.querySelector(".dc-n");if(!x||!td)return;const ch=td.querySelector(".chip");if(esIgv(x)&&j&&!ch)td.insertAdjacentHTML("beforeend",'<div><span class="chip ok mini">IGV Justo</span></div>');if((!j||!esIgv(x))&&ch)ch.parentElement.remove()});
  q("#dcEsperaNotaBox").hidden=!q("#dcEspera").checked;
  const act=CED.items.filter(x=>!(x.grupo==="601"&&e601==="no_aplica"));const sum=(L,k)=>r2c(L.reduce((s,x)=>s+(numDe(x[k])||0),0));
  for(const [g,id] of [["621","#dcSum621"],["601","#dcSum601"],["otros","#dcSumOtros"]]){const L=act.filter(x=>x.grupo===g);const a=sum(L,"a_pagar"),p=sum(L,"pagado");q(id).textContent=L.length&&(a||p)?`S/ ${money(a)} · pagado S/ ${money(p)}`:""}
  const a=sum(act,"a_pagar"),p=sum(act,"pagado");const post=j?r2c(act.filter(esIgv).reduce((s,x)=>s+Math.max(0,(numDe(x.a_pagar)||0)-(numDe(x.pagado)||0)),0)):0;
  const falta=Math.max(0,r2c(act.reduce((s,x)=>s+Math.max(0,(numDe(x.a_pagar)||0)-(numDe(x.pagado)||0)),0)-post));
  q("#dcTotales").innerHTML=`<span>Total del mes${post>0.004?` <span class="note">(sin S/ ${money(post)} de IGV postergado)</span>`:""}</span><b>S/ ${money(r2c(a-post))} · pagado S/ ${money(p)}${falta>0.004?` · <span class="v-bad">falta S/ ${money(falta)}</span>`:a>0.004?' · <span class="v-ok">todo pagado</span>':""}</b>`;
};
guardarCump=async function(ev){
  ev.preventDefault();if(!CED)return;actualizarDc();const {ruc,per}=CED;const err=q("#dcErr");err.hidden=true;
  const fallo=m=>{err.textContent=m;err.hidden=false;err.scrollIntoView({block:"nearest"})};
  const est=q("#dcEstado").value,e601=q("#dc601Estado").value;
  if(est==="declarado"&&!q("#dcFecha").value)return fallo("Escribe la fecha de presentación del PDT 621.");
  if(e601==="declarado"&&!q("#dc601Fecha").value)return fallo("Escribe la fecha de presentación del PDT 601 (PLAME).");
  const malos=[];const items=[];
  for(const x of CED.items){if(x.grupo==="601"&&e601==="no_aplica")continue;
    const a=numDe(x.a_pagar),p=numDe(x.pagado),nom=String(x.nombre||"").trim();
    if(isNaN(a)||a<0||isNaN(p)||p<0){malos.push(nom||"fila sin nombre");continue}
    if(x.grupo==="otros"&&!x.fracc_id&&!nom){if(a||p)malos.push("un tributo sin nombre");continue}
    items.push({_k:x._k,grupo:x.grupo,...(x.cat_id?{cat_id:+x.cat_id}:{}),nombre:nom.slice(0,80),codigo:String(x.codigo||"").slice(0,10),a_pagar:a,pagado:p,fecha_pago:x.fecha_pago||null,forma:x.forma||"",constancia:x.constancia||"",...(x.fracc_id?{fracc_id:+x.fracc_id,cuota:+x.cuota,vence:x.vence||null}:{})});
  }
  if(malos.length)return fallo(`Revisa los importes de: ${malos.join(", ")} (números sin signo negativo).`);
  const opt=id=>{const t=String(q(id).value||"").trim();if(!t)return {v:null,ok:true};const n=montoTxt(t);return {v:isNaN(n)?null:r2c(n),ok:!isNaN(n)}};
  const extra={};for(const [k,id] of [["ventas","#dcVentas"],["compras","#dcCompras"],["saldo_favor_igv","#dcSaldoIgv"],["saldo_detracciones","#dcSaldoDetr"]]){const o=opt(id);if(!o.ok)return fallo("Revisa las ventas, compras y saldos: deben ser números.");extra[k]=o.v}
  const b=q("#dcGuardar");b.disabled=true;
  try{
    /* constancias: se suben al guardar */
    for(const [key,file] of Object.entries(CED.archivos)){
      const ext=(file.name.match(/\.(pdf|png|jpe?g)$/i)||[,"pdf"])[1].toLowerCase();const path=`${ruc}/${per}/${Date.now()}-${key}.${ext}`;
      const {error}=await sb.storage.from("constancias").upload(path,file,{contentType:file.type||"application/pdf",upsert:false});
      if(error){b.disabled=false;return fallo(`No se pudo subir la constancia «${file.name}»: ${mensajeError(error)}`)}
      if(key==="pdt"||key==="pdt601"){if(CED.const[key])CED.quitarConst.push(CED.const[key]);CED.const[key]=path}
      else{const it=items.find(x=>"i"+x._k===key);if(it){if(it.constancia)CED.quitarConst.push(it.constancia);it.constancia=path}}
    }
    CED.archivos={};
    const sumW=(f,k)=>r2c(items.filter(f).reduce((s,x)=>s+x[k],0));
    const fp=items.map(x=>x.fecha_pago).filter(Boolean).sort().pop()||null;
    const fila={ruc_empresa:ruc,periodo:per,pdt_estado:est,pdt_fecha:est==="declarado"?q("#dcFecha").value:null,pdt_orden:est==="declarado"?q("#dcOrden").value.trim().slice(0,20):"",
      pdt601_estado:e601,pdt601_fecha:e601==="declarado"?q("#dc601Fecha").value:null,pdt601_orden:e601==="declarado"?q("#dc601Orden").value.trim().slice(0,20):"",sin_plame:e601==="no_aplica",
      pdt_constancia:CED.const.pdt||"",pdt601_constancia:CED.const.pdt601||"",igv_justo:q("#dcIgvJusto").checked,tributos:items.map(({_k,...x})=>x),
      igv_pagar:sumW(esIgv,"a_pagar"),igv_pagado:sumW(esIgv,"pagado"),renta_pagar:sumW(x=>x.grupo==="621"&&!esIgv(x),"a_pagar"),renta_pagado:sumW(x=>x.grupo==="621"&&!esIgv(x),"pagado"),
      planilla_pagar:sumW(x=>x.grupo==="601","a_pagar"),planilla_pagado:sumW(x=>x.grupo==="601","pagado"),fecha_pago:fp,...extra,
      detracciones:q("#dcDetr").value,deuda_sunat:q("#dcDeuda").value,espera:q("#dcEspera").checked,espera_nota:q("#dcEspera").checked?q("#dcEsperaNota").value.trim().slice(0,120):"",actualizado_por:DB.user.email||""};
    const {data,error}=await sb.from("cumplimiento").upsert([fila],{onConflict:"ruc_empresa,periodo"}).select();
    if(error){b.disabled=false;return fallo(mensajeError(error))}
    CUMP.filas.set(kC(ruc,per),(data&&data[0])||{...cumpDe(ruc,per),...fila});olvidarAud(ruc);
    if(CED.quitarConst.length)sb.storage.from("constancias").remove(CED.quitarConst).catch(()=>{});
  }finally{b.disabled=false}
  q("#dlgCump").close();aviso("Declaración y pago guardados");CED=null;
  renderInicio();renderCtx();if(CTX.sec==="informe")renderInforme();if(CTX.sec==="cal")renderCalendario();
};
function agregarOtro(){
  if(!CED)return;leerFilasCed();const t=V11.catalogo.find(x=>String(x.id)===q("#dcOtroTipo").value);if(!t)return;
  const k=Math.max(0,...CED.items.map(x=>x._k))+1;CED.items.push({grupo:"otros",cat_id:+t.id,nombre:t.nombre==="Otro"?"":t.nombre,codigo:t.codigo,a_pagar:"",pagado:"",fecha_pago:"",forma:"",constancia:"",_k:k});
  renderCedFilas();actualizarDc();const inp=q(`#dcTotros tr[data-k="${k}"] input[data-f="${t.nombre==="Otro"?"nombre":"a_pagar"}"]`);if(inp)inp.focus();
}
function traerDeLiq(){
  if(!CED)return;leerFilasCed();const {ruc,per}=CED;let t=null;
  for(const en of [ENGINE,CON&&CON.plMotor&&CON.plMotor.eng]){if(!en||!en.tributosPlame)continue;const x=en.tributosPlame();if(x&&x.ruc===ruc&&x.periodo===per){t=x;break}}
  if(!t){aviso("Primero carga la liquidación de esta empresa y periodo en «Liquidación y PLAME» o en Asientos CONCAR → Planilla");return}
  const M={"5210":t.essalud,"5310":t.onp,"3051":t.renta5,"3042":t.renta4};let n=0;
  for(const [cod,val] of Object.entries(M)){let x=CED.items.find(i=>i.grupo==="601"&&i.codigo===cod);
    if(!x&&val>0.004){const cat=V11.catalogo.find(c=>c.grupo==="601"&&c.codigo===cod);x={grupo:"601",cat_id:cat?+cat.id:undefined,nombre:cat?cat.nombre:cod,codigo:cod,a_pagar:"",pagado:"",fecha_pago:"",forma:"",constancia:"",_k:Math.max(0,...CED.items.map(z=>z._k))+1};CED.items.push(x)}
    if(x){x.a_pagar=valIn(val);n++}}
  if(q("#dc601Estado").value==="no_aplica")q("#dc601Estado").value="pendiente";
  renderCedFilas();actualizarDc();aviso(`Montos del PLAME traídos de la liquidación: EsSalud S/ ${money(t.essalud)} · ONP S/ ${money(t.onp)} · 5.ª S/ ${money(t.renta5)} · 4.ª S/ ${money(t.renta4)}`);
}
function elegirConst(key,file){
  if(!CED||!file)return;
  if(!/^(application\/pdf|image\/png|image\/jpeg)$/.test(file.type)&&!/\.(pdf|png|jpe?g)$/i.test(file.name)){aviso("La constancia debe ser PDF, PNG o JPG");return}
  if(file.size>5*1024*1024){aviso("La constancia pesa más de 5 MB");return}
  leerFilasCed();CED.archivos[key]=file;renderCedFilas();actualizarDc();
}
function quitarConst(key){
  if(!CED)return;leerFilasCed();if(CED.archivos[key]){delete CED.archivos[key]}
  else if(key==="pdt"||key==="pdt601"){if(CED.const[key])CED.quitarConst.push(CED.const[key]);CED.const[key]=""}
  else{const x=CED.items.find(i=>"i"+i._k===key);if(x&&x.constancia){CED.quitarConst.push(x.constancia);x.constancia=""}}
  renderCedFilas();actualizarDc();
}
async function verConstancia(path){
  const {data,error}=await sb.storage.from("constancias").createSignedUrls([path],600);
  const u=!error&&data&&data[0]&&data[0].signedUrl;if(!u){aviso(error?mensajeError(error):"No se encontró la constancia");return}
  abrirUrl(u);
}
/* ---- Fraccionamientos ---- */
let FR_ED=null;
function abrirFracc(ruc,id){
  if(!DB.v11){aviso("Ejecuta supabase_actualizacion_v11.sql en Supabase para registrar fraccionamientos");return}
  const e=empDe(ruc);if(!e)return;const f=id?V11.fracc.find(x=>String(x.id)===String(id)):null;FR_ED={ruc,id:f?f.id:null};
  q("#frTitulo").textContent=`${f?"Editar":"Registrar"} fraccionamiento · ${e.nombre}`;
  const v=(i,x)=>{q(i).value=x==null?"":x};
  v("#frTipo",f?f.tipo:"art36");v("#frRes",f?f.resolucion:"");v("#frDeuda",f&&f.deuda_total!=null?valIn(f.deuda_total):"");v("#frCuotas",f?f.cuotas:"");v("#frMonto",f?valIn(f.cuota_monto):"");
  const pm=f?f.primera_cuota:perMas(periodoPanel(),1);v("#frPrimera",`${pm.slice(0,4)}-${pm.slice(4)}`);v("#frPagadas",f?f.cuotas_pagadas_antes:0);v("#frEstado",f?f.estado:"vigente");v("#frNota",f?f.nota:"");
  q("#frQuitar").hidden=!f;q("#frQuitar").textContent="Quitar";q("#frErr").hidden=true;q("#dlgFracc").showModal();q("#frRes").focus();
}
async function guardarFracc(ev){
  ev.preventDefault();if(!FR_ED)return;const err=q("#frErr");err.hidden=true;const fallo=m=>{err.textContent=m;err.hidden=false};
  const cuotas=parseInt(q("#frCuotas").value,10),monto=numDe(q("#frMonto").value),pag=parseInt(q("#frPagadas").value||"0",10),pm=q("#frPrimera").value.replace("-","");
  const deudaT=String(q("#frDeuda").value).trim(),deuda=deudaT?numDe(deudaT):null;
  if(!(cuotas>=1&&cuotas<=120))return fallo("El número de cuotas debe estar entre 1 y 120.");
  if(!(monto>0))return fallo("Escribe el monto de la cuota mensual.");
  if(!/^\d{6}$/.test(pm))return fallo("Elige el mes de la primera cuota.");
  if(!(pag>=0&&pag<=cuotas))return fallo("Las cuotas ya pagadas no pueden ser más que el total de cuotas.");
  if(deudaT&&(isNaN(deuda)||deuda<0))return fallo("Revisa la deuda total.");
  const fila={ruc_empresa:FR_ED.ruc,tipo:q("#frTipo").value,resolucion:q("#frRes").value.trim().slice(0,60),cuotas,cuota_monto:monto,primera_cuota:pm,cuotas_pagadas_antes:pag,deuda_total:deuda,estado:q("#frEstado").value,nota:q("#frNota").value.trim().slice(0,200),actualizado_por:DB.user.email||""};
  const r=FR_ED.id?await sb.from("fraccionamientos").update(fila).eq("id",FR_ED.id).select():await sb.from("fraccionamientos").insert(fila).select();
  if(r.error)return fallo(mensajeError(r.error));const row=r.data&&r.data[0];if(!row)return fallo("No se guardó el fraccionamiento.");
  const i=V11.fracc.findIndex(x=>x.id===row.id);if(i>=0)V11.fracc[i]=row;else V11.fracc.push(row);olvidarAud(FR_ED.ruc);
  q("#dlgFracc").close();aviso("Fraccionamiento guardado");refrescarTrasFracc(FR_ED.ruc);
}
async function quitarFracc(){
  if(!FR_ED||!FR_ED.id)return;
  if(!FR_ED.confirmar){FR_ED.confirmar=true;q("#frQuitar").textContent="Sí, quitar";const er=q("#frErr");er.textContent="¿Quitar este fraccionamiento? Sus cuotas dejarán de aparecer cada mes; lo ya registrado en cada mes se conserva. Pulsa «Sí, quitar» para confirmar.";er.hidden=false;return}
  const {error}=await sb.from("fraccionamientos").delete().eq("id",FR_ED.id);if(error){aviso(mensajeError(error));return}
  V11.fracc=V11.fracc.filter(x=>x.id!==FR_ED.id);q("#dlgFracc").close();aviso("Fraccionamiento quitado");refrescarTrasFracc(FR_ED.ruc);
}
function refrescarTrasFracc(ruc){
  if(CED&&CED.ruc===ruc&&q("#dlgCump").open){leerFilasCed();const f=V11.fracc;for(const fr of fraccDe(ruc)){const cu=cuotaDelPeriodo(fr,CED.per);if(cu&&!CED.items.some(x=>+x.fracc_id===+fr.id&&+x.cuota===cu.k))CED.items.push({...itemCuota(fr,cu),a_pagar:valIn(cu.monto),pagado:"",_k:Math.max(0,...CED.items.map(z=>z._k))+1})}
    CED.items=CED.items.filter(x=>!x.fracc_id||f.some(z=>+z.id===+x.fracc_id));renderCedFilas();actualizarDc()}
  renderInicio();if(CTX.sec==="cal")renderCalendario();
}
/* ---- Tablas SUNAT: catálogo de tributos y calendario anual (editables por la administradora) ---- */
const MES_OPC=[["0","Cada mes"],...MESES_UI.map((m,i)=>[String(i+1),m])];
const ED={
  tributos:{tabla:"tributos_catalogo",arr:()=>V11.catalogo,set:a=>{V11.catalogo=a},orden:(a,b)=>a.grupo.localeCompare(b.grupo)||a.orden-b.orden||a.id-b.id,req:"nombre",
    cols:[{k:"grupo",t:"Grupo",tipo:"sel",o:[["621","PDT 621"],["601","PDT 601"],["otros","Otros"]]},{k:"codigo",t:"Código",tipo:"text",max:10,w:72},{k:"nombre",t:"Nombre",tipo:"text",max:80,w:230},
      {k:"regimen",t:"Régimen",tipo:"sel",o:[["","Todos"],["general","General"],["mype","MYPE Tributario"],["rer","RER"],["nrus","Nuevo RUS"]]},
      {k:"aplica",t:"Solo para",tipo:"sel",o:[["","Todas"],["retencion","Agentes de retención"],["percepcion","Agentes de percepción"],["fraccionamiento","Fraccionamientos"]]},
      {k:"entidad",t:"Entidad",tipo:"text",max:40,w:100},{k:"orden",t:"Orden",tipo:"num",w:60},{k:"activo",t:"Activo",tipo:"chk"},{k:"nota",t:"Nota",tipo:"text",max:200,w:200}]},
  calendario:{tabla:"obligaciones_calendario",arr:()=>V11.calendario,set:a=>{V11.calendario=a},orden:(a,b)=>(a.mes||13)-(b.mes||13)||(a.dia||0)-(b.dia||0)||a.id-b.id,req:"nombre",
    cols:[{k:"nombre",t:"Obligación",tipo:"text",max:120,w:240},{k:"mes",t:"Mes",tipo:"sel",o:MES_OPC},{k:"dia",t:"Día",tipo:"num",w:56},
      {k:"aplica",t:"Aplica a",tipo:"sel",o:[["todas","Todas"],["con_trabajadores","Con trabajadores"],["general_mype","General y MYPE"],["general","Régimen General"],["mype","MYPE Tributario"],["rer","RER"]]},
      {k:"nota",t:"Nota",tipo:"text",max:300,w:220},{k:"base_legal",t:"Base legal",tipo:"text",max:120,w:120},{k:"activo",t:"Activo",tipo:"chk"}]}
};
function celdaEd(c,v,ad){
  if(!ad){if(c.tipo==="chk")return v?"Sí":"No";if(c.tipo==="sel"){const o=c.o.find(x=>x[0]===String(v??""));return escH(o?o[1]:v??"")}return escH(v??"")}
  if(c.tipo==="chk")return `<input type="checkbox" data-k="${c.k}"${v?" checked":""} aria-label="${c.t}">`;
  if(c.tipo==="sel")return `<select data-k="${c.k}" aria-label="${c.t}">${c.o.map(([a,b])=>`<option value="${a}"${String(v??"")===a?" selected":""}>${escH(b)}</option>`).join("")}</select>`;
  return `<input type="${c.tipo==="num"?"number":"text"}" data-k="${c.k}" value="${escH(v??"")}"${c.max?` maxlength="${c.max}"`:""} style="width:${c.w||120}px" aria-label="${c.t}">`;
}
function editorHtml(id){
  const E=ED[id],ad=!!DB.admin&&DB.v11,L=E.arr().slice().sort(E.orden);
  const nuevo={activo:true,grupo:"otros",mes:"0",aplica:id==="calendario"?"todas":"",orden:0,entidad:"SUNAT"};
  return `<div class="scroll"><table class="ed-tbl"><thead><tr>${E.cols.map(c=>`<th>${c.t}</th>`).join("")}${ad?"<th></th>":""}</tr></thead><tbody>
    ${L.map(r=>`<tr data-ed="${id}" data-row="${r.id}"${r.activo?"":' class="inactiva"'}>${E.cols.map(c=>`<td>${celdaEd(c,r[c.k],ad)}</td>`).join("")}${ad?`<td class="acc"><button type="button" class="btn ghost sm" data-edsave>Guardar</button><button type="button" class="linkbtn" data-eddel>Quitar</button></td>`:""}</tr>`).join("")||`<tr class="empty-row"><td colspan="${E.cols.length+1}">Sin filas.</td></tr>`}
    ${ad?`<tr data-ed="${id}" data-row="nuevo" class="ed-nuevo">${E.cols.map(c=>`<td>${celdaEd(c,nuevo[c.k]??"",true)}</td>`).join("")}<td class="acc"><button type="button" class="btn sm" data-edsave>Agregar</button></td></tr>`:""}
  </tbody></table></div>${ad?"":'<p class="note">Solo las administradoras pueden cambiar esta tabla.</p>'}`;
}
async function guardarEd(tr){
  const id=tr.dataset.ed,E=ED[id],rid=tr.dataset.row;const o={};
  for(const c of E.cols){const el=tr.querySelector(`[data-k="${c.k}"]`);if(!el)continue;o[c.k]=c.tipo==="chk"?el.checked:c.tipo==="num"?(el.value===""?null:parseInt(el.value,10)):c.tipo==="sel"&&c.k==="mes"?parseInt(el.value,10):el.value.trim()}
  if(!String(o[E.req]||"").trim()){aviso("Escribe el nombre");return}
  if(id==="tributos"&&o.orden==null)o.orden=0;
  if(id==="calendario"&&o.dia!=null&&!(o.dia>=1&&o.dia<=31)){aviso("El día debe estar entre 1 y 31");return}
  const r=rid==="nuevo"?await sb.from(E.tabla).insert(o).select():await sb.from(E.tabla).update(o).eq("id",rid).select();
  if(r.error){aviso(/row-level|permission/i.test(r.error.message)?"No se guardó: solo las administradoras pueden cambiar esta tabla.":mensajeError(r.error));return}
  const row=r.data&&r.data[0];if(!row){aviso("No se guardó: solo las administradoras pueden cambiar esta tabla.");return}
  const a=E.arr().slice();const i=a.findIndex(x=>String(x.id)===String(row.id));if(i>=0)a[i]=row;else a.push(row);E.set(a);aviso("Guardado");renderTablasV11();
}
async function quitarEd(tr){
  const id=tr.dataset.ed,E=ED[id],rid=tr.dataset.row;
  if(tr.dataset.conf!=="1"){tr.dataset.conf="1";const b=tr.querySelector("[data-eddel]");b.textContent="¿Quitar? Sí";return}
  const {data,error}=await sb.from(E.tabla).delete().eq("id",rid).select();
  if(error||!data||!data.length){aviso(error?mensajeError(error):"No se quitó: solo las administradoras pueden cambiar esta tabla.");return}
  E.set(E.arr().filter(x=>String(x.id)!==String(rid)));aviso("Quitado");renderTablasV11();
}
function renderTablasV11(){
  const t=q("#refTributos"),c=q("#refCalendario");if(!t||!c)return;
  t.hidden=REFV.tab!=="tributos";c.hidden=REFV.tab!=="calendario";
  if(REFV.tab==="tributos")q("#refTributosTabla").innerHTML=DB.v11?editorHtml("tributos"):'<p class="note">Ejecuta supabase_actualizacion_v11.sql para tener el catálogo de tributos.</p>';
  if(REFV.tab==="calendario")q("#refCalendarioTabla").innerHTML=DB.v11?editorHtml("calendario"):'<p class="note">Ejecuta supabase_actualizacion_v11.sql para tener el calendario de obligaciones.</p>';
}
const renderConsulta0=renderConsulta;renderConsulta=function(){renderConsulta0();renderTablasV11()};
/* ---- Calendario de obligaciones (Seguimiento → Calendario) ---- */
const CAL={anio:null};
function aplicaA(e,ob){const r=e.regimen||"";switch(ob.aplica){case "con_trabajadores":return e.conTrab!==false;case "general_mype":return r===""||r==="general"||r==="mype";case "general":return r==="general";case "mype":return r==="mype";case "rer":return r==="rer";default:return true}}
function renderCalendario(){
  if(!DB.user||!q("#calGrid"))return;
  const y=CAL.anio||+periodoPanel().slice(0,4);CAL.anio=y;q("#calAnioTxt").textContent=String(y);
  const act=DB.empresas.filter(e=>e.activa);const hoy=hoyISO(),mesHoy=hoy.slice(0,7);
  q("#calV11").hidden=!!DB.v11;
  q("#calGrid").innerHTML=Array.from({length:12},(_,i)=>{
    const m=i+1,mp=`${y}${p2(m)}`,perDec=perMas(mp,-1);
    const cr=REF.cronograma.filter(c=>c.periodo===perDec).map(c=>c.fecha).sort();
    const dec=act.filter(e=>{const c=cumpDe(e.ruc,perDec);return c&&c.pdt_estado==="declarado"}).length;
    const pasado=`${y}-${p2(m)}`<=mesHoy;
    const cuotas=[];for(const f of V11.fracc){if(f.estado!=="vigente")continue;const k=mesesEntre(f.primera_cuota,mp)+1;if(k>=1&&k<=+f.cuotas&&k>+f.cuotas_pagadas_antes){const e=empDe(f.ruc_empresa);if(e&&e.activa)cuotas.push({f,e,k})}}
    const obs=V11.calendario.filter(o=>o.activo&&(+o.mes===m||+o.mes===0&&`${y}-${p2(m)}`===mesHoy)).sort((a,b)=>(+a.mes===0)-(+b.mes===0)||(a.dia||40)-(b.dia||40)).map(o=>{const L=act.filter(e=>aplicaA(e,o));
      return `<li${+o.mes===0?' class="cada-mes"':""}><b>${o.dia?`${o.dia} ${MES_CORTO[i]} · `:""}${escH(o.nombre)}</b><span class="note" title="${escH(L.map(e=>e.nombre).join("\n"))}">${L.length} empresa${L.length===1?"":"s"}${o.nota?` · ${escH(o.nota)}`:""}</span></li>`}).join("");
    return `<article class="cal-mes${`${y}-${p2(m)}`===mesHoy?" hoy":""}"><h3>${MESES_UI[i]}</h3><ul>
      <li><b>PDT 621 y PLAME de ${escH(MESES_UI[+perDec.slice(4)-1].toLowerCase())}</b><span class="note">${cr.length?`del ${+cr[0].slice(8)} al ${+cr[cr.length-1].slice(8)} de ${MES_CORTO[i]}`:"sin fechas en Tablas SUNAT"}${pasado||dec?` · ${dec} de ${act.length} declaradas`:""}</span></li>
      ${cuotas.length?`<li><b>${cuotas.length} cuota${cuotas.length===1?"":"s"} de fraccionamiento · S/ ${money(cuotas.reduce((s,x)=>s+ +x.f.cuota_monto,0))}</b><span class="note" title="${escH(cuotas.map(x=>`${x.e.nombre}: cuota ${x.k} de ${x.f.cuotas}`).join("\n"))}">vencen el ${escH(fechaCorta(ultimoHabil(mp)))}</span></li>`:""}
      ${obs}</ul></article>`}).join("");
}
/* ---- Honorarios del estudio (solo administradoras) ---- */
const honDe=(ruc,per)=>V11.honorarios.find(h=>h.ruc_empresa===ruc&&h.periodo===per)||null;
function renderHonorarios(){
  if(!DB.user||!q("#honTabla"))return;const per=periodoPanel();
  const ok=DB.v11&&DB.admin;q("#honSinAcceso").hidden=ok;q("#honCuerpo").hidden=!ok;if(!ok)return;
  q("#honTitulo").textContent=`Honorarios del estudio · ${perLabel(per)}`;
  const act=DB.empresas.filter(e=>e.activa).sort((a,b)=>a.nombre.localeCompare(b.nombre));
  const pend=V11.honorarios.filter(h=>h.estado==="pendiente"&&nN(h.monto)>0&&h.periodo<=per);
  const porCobrar=r2c(pend.reduce((s,h)=>s+nN(h.monto),0));const cobrado=r2c(V11.honorarios.filter(h=>h.periodo===per&&h.estado==="pagado").reduce((s,h)=>s+nN(h.monto),0));
  const deben=new Map();for(const h of pend)deben.set(h.ruc_empresa,(deben.get(h.ruc_empresa)||0)+1);const morosos=[...deben.values()].filter(n=>n>=2).length;
  const delMes=r2c(V11.honorarios.filter(h=>h.periodo===per&&h.estado!=="no_cobra").reduce((s,h)=>s+nN(h.monto),0));
  const k=(t,v,s,cl)=>`<div class="in-kpi${cl?" "+cl:""}"><span>${t}</span><b>${v}</b><small>${s}</small></div>`;
  q("#honKpis").innerHTML=k("Honorarios del mes",`S/ ${money(delMes)}`,`${V11.honorarios.filter(h=>h.periodo===per).length} de ${act.length} empresas con monto`)+k("Cobrado del mes",`S/ ${money(cobrado)}`,delMes>0?`${Math.round(cobrado/delMes*100)} % del mes`:"—",cobrado>=delMes&&delMes>0?"ok":"")
    +k("Por cobrar (todos los meses)",`S/ ${money(porCobrar)}`,`${pend.length} recibo${pend.length===1?"":"s"} pendiente${pend.length===1?"":"s"}`,porCobrar>0?"warn":"ok")+k("Clientes que deben 2 meses o más",morosos,morosos?"revisa la cobranza":"al día",morosos?"bad":"ok");
  q("#honTabla").innerHTML=act.map(e=>{const h=honDe(e.ruc,per)||{};const n=deben.get(e.ruc)||0;
    return `<tr data-hon="${e.ruc}"><td data-l="Empresa" class="wrap"><b>${escH(e.nombre)}</b><div class="note mono">${e.ruc}</div></td>
      <td data-l="Monto"><input type="text" data-h="monto" value="${escH(h.monto!=null?valIn(h.monto):"")}" inputmode="decimal" placeholder="0.00" aria-label="Honorario de ${escH(e.nombre)}"></td>
      <td data-l="Recibo por honorarios"><input type="text" data-h="rhe" value="${escH(h.rhe||"")}" maxlength="20" placeholder="E001-25" aria-label="Recibo por honorarios"></td>
      <td data-l="Emisión"><input type="date" data-h="fecha_emision" value="${escH(h.fecha_emision||"")}" aria-label="Fecha de emisión"></td>
      <td data-l="Estado"><select data-h="estado" aria-label="Estado del cobro"><option value="pendiente"${h.estado==="pendiente"||!h.estado?" selected":""}>Pendiente</option><option value="pagado"${h.estado==="pagado"?" selected":""}>Pagado</option><option value="no_cobra"${h.estado==="no_cobra"?" selected":""}>No se cobra</option></select></td>
      <td data-l="Pagado el"><input type="date" data-h="fecha_pago" value="${escH(h.fecha_pago||"")}" aria-label="Fecha de pago"></td>
      <td data-l="Debe" class="num">${n?`<span class="chip ${n>=2?"bad":"warn"}">${n} mes${n===1?"":"es"}</span>`:'<span class="note">—</span>'}</td>
      <td class="acc"><button type="button" class="btn ghost sm" data-honsave>Guardar</button></td></tr>`}).join("")||`<tr class="empty-row"><td colspan="8">No hay empresas activas.</td></tr>`;
}
async function guardarHon(tr){
  const ruc=tr.dataset.hon,per=periodoPanel();const g=k=>tr.querySelector(`[data-h="${k}"]`).value;
  const m=numDe(g("monto"));if(isNaN(m)||m<0){aviso("Revisa el monto del honorario");return}
  const fila={ruc_empresa:ruc,periodo:per,monto:m,rhe:g("rhe").trim().slice(0,20),fecha_emision:g("fecha_emision")||null,estado:g("estado"),fecha_pago:g("estado")==="pagado"?(g("fecha_pago")||hoyISO()):null,actualizado_por:DB.user.email||""};
  const {data,error}=await sb.from("honorarios").upsert([fila],{onConflict:"ruc_empresa,periodo"}).select();
  if(error||!data||!data.length){aviso(error?mensajeError(error):"No se guardó: solo las administradoras pueden registrar honorarios.");return}
  const i=V11.honorarios.findIndex(h=>h.ruc_empresa===ruc&&h.periodo===per);if(i>=0)V11.honorarios[i]=data[0];else V11.honorarios.push(data[0]);
  aviso("Honorario guardado");renderHonorarios();
}
async function copiarHonorarios(){
  const per=periodoPanel(),ant=perMas(per,-1);const filas=[];
  for(const e of DB.empresas.filter(x=>x.activa)){if(honDe(e.ruc,per))continue;const h=honDe(e.ruc,ant);if(h&&nN(h.monto)>0&&h.estado!=="no_cobra")filas.push({ruc_empresa:e.ruc,periodo:per,monto:nN(h.monto),estado:"pendiente",actualizado_por:DB.user.email||""})}
  if(!filas.length){aviso(`No hay montos de ${perLabel(ant).toLowerCase()} para copiar`);return}
  const {data,error}=await sb.from("honorarios").upsert(filas,{onConflict:"ruc_empresa,periodo",ignoreDuplicates:true}).select();
  if(error){aviso(mensajeError(error));return}
  for(const r of data||[])V11.honorarios.push(r);aviso(`${(data||[]).length} honorario(s) copiados de ${perLabel(ant).toLowerCase()}`);renderHonorarios();
}
/* ---- Ficha de la empresa en el formulario ---- */
function llenarFicha(e){
  const box=q("#feFicha");if(!box)return;box.hidden=!DB.v11;
  q("#feRegimen").value=e?e.regimen||"":"";q("#feResp").value=e?e.responsable||"":"";q("#feCNombre").value=e?e.cNombre||"":"";q("#feCCorreo").value=e?e.cCorreo||"":"";q("#feCTel").value=e?e.cTel||"":"";
  q("#feConTrab").checked=e?e.conTrab!==false:true;q("#feAgRet").checked=!!(e&&e.agRet);q("#feAgPer").checked=!!(e&&e.agPer);q("#feRemype").checked=!!(e&&e.remype);
  q("#feRespLista").innerHTML=equipo().map(x=>`<option value="${escH(x)}">`).join("");
}
const fichaForm=()=>DB.v11?{regimen:q("#feRegimen").value,responsable:q("#feResp").value.trim().toLowerCase().slice(0,120),cNombre:q("#feCNombre").value.trim().slice(0,120),cCorreo:q("#feCCorreo").value.trim().slice(0,120),cTel:q("#feCTel").value.trim().slice(0,30),
  conTrab:q("#feConTrab").checked,agRet:q("#feAgRet").checked,agPer:q("#feAgPer").checked,remype:q("#feRemype").checked}:{};
/* ---- Enlaces de la versión 11 ---- */
function enlazarV11(){
  q("#inKpis").addEventListener("click",e=>{const b=e.target.closest("[data-inf]");if(!b)return;INI.filtro=INI.filtro===b.dataset.inf?"todas":b.dataset.inf;renderInicio()});
  q("#inResp").addEventListener("change",e=>{INI.resp=e.target.value;renderInicio()});
  q("#inCarga").addEventListener("click",e=>{const b=e.target.closest("[data-inresp]");if(!b)return;INI.resp=INI.resp===b.dataset.inresp?"todas":b.dataset.inresp;renderInicio()});
  const tb=q("#inTabla");
  const alternar=tr=>{const r=tr.dataset.emp;if(V11.abiertos.has(r))V11.abiertos.delete(r);else V11.abiertos.add(r);renderInicio();const n=q(`#inTabla tr.in-row[data-emp="${r}"]`);if(n)n.focus()};
  tb.addEventListener("click",e=>{
    const p=e.target.closest("[data-p7]");if(p){e.stopPropagation();const k=p.dataset.p7,ruc=p.dataset.ruc,per=periodoPanel();
      if(k==="cliente"){const c=cumpDe(ruc,per);if(c&&c.espera){V11.abiertos.add(ruc);renderInicio()}else abrirPedido(ruc,per)}
      else if(k==="pdt"||k==="pago")abrirCump(ruc,per);
      else{ctxDesde({ruc,periodo:per},"panel");irA({ventas:"sunat",compras:"compras",liq:"exportar",plame:"exportar"}[k])}return}
    if(e.target.closest("button,a,input,select,label,textarea,.in-det"))return;
    const tr=e.target.closest("tr.in-row");if(tr)alternar(tr);
  });
  tb.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches("tr.in-row")){e.preventDefault();alternar(e.target)}});
  document.addEventListener("click",e=>{
    const t=e.target;let b;
    if((b=t.closest("[data-ficha]"))){abrirFormEmpresa(b.dataset.ficha);return}
    if((b=t.closest("[data-pedido]"))){abrirPedido(b.dataset.pedido,periodoPanel());return}
    if((b=t.closest("[data-recibi]"))){recibiInfo(b.dataset.recibi,periodoPanel());return}
    if((b=t.closest("[data-fraccnuevo]"))){abrirFracc(b.dataset.fraccnuevo);return}
    if((b=t.closest("[data-fracc]"))){const f=V11.fracc.find(x=>String(x.id)===b.dataset.fracc);if(f)abrirFracc(f.ruc_empresa,f.id);return}
    if((b=t.closest("[data-vistacli]"))){vistaCliente(b.dataset.vistacli,periodoPanel());return}
    if((b=t.closest("[data-verconst]"))){e.preventDefault();verConstancia(b.dataset.verconst);return}
  });
  /* ventana de declaración y pago */
  const fc=q("#formCump");
  fc.addEventListener("click",e=>{const t=e.target;let b;
    if((b=t.closest("[data-quitarit]"))){leerFilasCed();CED.items=CED.items.filter(x=>String(x._k)!==b.dataset.quitarit);renderCedFilas();actualizarDc();return}
    if((b=t.closest("[data-constquitar]"))){quitarConst(b.dataset.constquitar);return}
    if(t.closest("#dcOtroAgregar")){agregarOtro();return}
    if(t.closest("#dc601Traer")){traerDeLiq();return}
    if(t.closest("#dcFraccNuevo")){if(CED)abrirFracc(CED.ruc);return}
  });
  fc.addEventListener("change",e=>{const f=e.target.closest("[data-constf]");if(f){const file=f.files[0];f.value="";elegirConst(f.dataset.constf,file)}});
  /* pedido */
  q("#pdCopiar").addEventListener("click",()=>registrarPedido("copiar"));q("#pdCorreo").addEventListener("click",()=>registrarPedido("correo"));
  q("#pdWsp").addEventListener("click",()=>registrarPedido("wsp"));q("#pdMarcar").addEventListener("click",()=>registrarPedido("marcar"));
  q("#pdCancelar").addEventListener("click",()=>q("#dlgPedido").close());
  /* fraccionamiento */
  q("#formFracc").addEventListener("submit",guardarFracc);q("#frCancelar").addEventListener("click",()=>q("#dlgFracc").close());q("#frQuitar").addEventListener("click",quitarFracc);
  /* tablas, calendario y honorarios */
  q("#sec-consulta").addEventListener("click",e=>{const s=e.target.closest("[data-edsave]");if(s){guardarEd(s.closest("tr"));return}const d=e.target.closest("[data-eddel]");if(d)quitarEd(d.closest("tr"))});
  q("#calPrev").addEventListener("click",()=>{CAL.anio=(CAL.anio||+periodoPanel().slice(0,4))-1;renderCalendario()});
  q("#calNext").addEventListener("click",()=>{CAL.anio=(CAL.anio||+periodoPanel().slice(0,4))+1;renderCalendario()});
  q("#honTabla").addEventListener("click",e=>{const b=e.target.closest("[data-honsave]");if(b)guardarHon(b.closest("tr"))});
  q("#honTabla").addEventListener("change",e=>{if(e.target.matches('[data-h="estado"]')&&e.target.value==="pagado"){const f=e.target.closest("tr").querySelector('[data-h="fecha_pago"]');if(!f.value)f.value=hoyISO()}});
  q("#honCopiar").addEventListener("click",copiarHonorarios);
  for(const d of ["#dlgPedido","#dlgFracc"])q(d).addEventListener("click",e=>{if(e.target.closest("[data-close]"))q(d).close()});
}
Object.assign(NOMBRE_TABLA,{cumplimiento:"Declaración y pago",fraccionamientos:"Fraccionamientos",tributos_catalogo:"Catálogo de tributos",obligaciones_calendario:"Calendario de obligaciones",honorarios:"Honorarios",auditoria:"Registro de cambios"});

const irA1=irA;irA=function(sec){irA1(sec);if(CTX.sec==="cal")renderCalendario();if(CTX.sec==="hon")renderHonorarios()};
const aplicarCtx1=aplicarCtx;aplicarCtx=function(o){aplicarCtx1(o);if(DB.user&&CTX.sec==="cal"){CAL.anio=null;renderCalendario()}if(DB.user&&CTX.sec==="hon")renderHonorarios()};
/* Ganchos solo para las pruebas automáticas (no se activan en uso normal) */
if(window.__pruebas)window.__inorder={tributosPlame:()=>ENGINE&&ENGINE.tributosPlame(),copiaSeguridad:()=>copiaSeguridad()};
const renderInicio1=renderInicio;renderInicio=function(){renderInicio1();const hb=q('.nav button[data-sec="hon"]');if(hb)hb.hidden=!(DB.v11&&DB.admin)};

/* ---------- 10. Sesión, navegación e inicio ---------- */
function irA(sec){
  if(sec==="sugerencias"){sec="notas";NOTAS.tab="pagina"}
  if(!q("#sec-"+sec))sec="panel";
  qa(".main>.section").forEach(s=>s.hidden=s.id!=="sec-"+sec);
  qa(".nav button").forEach(b=>{if(b.dataset.sec===sec)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")});
  q("#sidebar").classList.remove("open");q("#menuToggle").setAttribute("aria-expanded","false");
  if(location.hash!=="#"+sec)history.replaceState(null,"","#"+sec);
  if(sec==="sugerencias"){sec="notas";NOTAS.tab="pagina"}
  if(sec==="notas")renderNotasTab();if(sec==="sunat")renderSunat();if(sec==="compras")renderCompras();if(sec==="concar")renderConcar();if(sec==="config"){renderCorreoCfg();renderTCcfg();renderMantEmpresas();renderMantenimiento()}
  if(sec==="consulta")renderConsulta();if(sec==="config")renderParametros();
  CTX.sec=sec;renderCtx();
  window.scrollTo(0,0);
}
function mostrarLogin(msg,tipo){
  q("#boot").hidden=true;q("#app").hidden=true;q("#login").hidden=false;
  const e=q("#loginErr");if(msg){e.textContent=msg;e.className="alertbox "+(tipo||"bad");e.hidden=false}else e.hidden=true;
  if(!configurado){q("#configErr").hidden=false;q("#loginBtn").disabled=true}
  else setTimeout(()=>q("#loginEmail").focus(),0);
}
async function cerrarSesion(motivo){
  try{await guardarAhora()}catch(e){}
  if(motivo)try{sessionStorage.setItem("plame-motivo",motivo)}catch(e){}
  saliendo=true;await sb.auth.signOut().catch(()=>{});location.replace(location.pathname);
}
let saliendo=false,ultimaActividad=Date.now();
function vigilarInactividad(){
  ["pointerdown","keydown","wheel","touchstart"].forEach(ev=>addEventListener(ev,()=>{ultimaActividad=Date.now()},{passive:true}));
  setInterval(()=>{const min=+(prefs().inactividad??30);if(DB.user&&min>0&&Date.now()-ultimaActividad>min*60000)cerrarSesion("Tu sesión se cerró por inactividad. Vuelve a ingresar.")},30000);
}
async function entrar(session){
  DB.user=session.user;q("#boot").hidden=false;q("#login").hidden=true;
  try{
    const [emp,cfg,aj,exp]=await Promise.all([traerTodo("empresas","*","ruc"),traerTodo("configuracion_empresa","ruc,ajustes","ruc"),traerTodo("ajustes_periodo","ruc,periodo,correcciones,recibos","ruc"),traerTodo("exportaciones","*","id")]);
    /* Códigos propios (versión 2). Si la actualización de la base de datos aún no se
       ejecutó, la página sigue funcionando como la versión 1 y muestra un aviso. */
    try{DB.codigos.splice(0,DB.codigos.length,...await traerTodo("codigos_plame","*","id"));DB.v2=true}
    catch(err){if(/does not exist|schema cache|Could not find the table/i.test(String(err&&err.message)))DB.v2=false;else throw err}
    if(DB.v2&&emp.length&&!("color" in emp[0]))DB.v2=false;
    /* Versión 3: validaciones SUNAT y sugerencias (si el SQL aún no se ejecutó, el resto sigue funcionando) */
    try{DB.sugerencias=await traerTodo("sugerencias","*","id");DB.v3=true}
    catch(err){if(/does not exist|schema cache|Could not find the table/i.test(String(err&&err.message)))DB.v3=false;else throw err}
    /* Versión 4: comentarios y recomendaciones por periodo */
    try{DB.notas=await traerTodo("notas_periodo","*","id");DB.v4=true}
    catch(err){if(/does not exist|schema cache|Could not find the table/i.test(String(err&&err.message)))DB.v4=false;else throw err}
    /* Versión 5: historial del Registro de Compras (sin los resultados, que se leen al abrir cada uno) */
    try{RC.historial=(await traerTodo("validaciones_compras","id,ruc_empresa,razon_social,periodo,archivo_excel,archivo_txt,cargado_excel_en,cargado_txt_en,tolerancia,resumen,usuario_id,usuario_email,creado_en","id")).sort((a,b)=>String(b.creado_en).localeCompare(String(a.creado_en)));DB.v5=true}
    catch(err){if(/does not exist|schema cache|Could not find the table/i.test(String(err&&err.message)))DB.v5=false;else throw err}
    /* Versión 8: tablas SUNAT, administradoras y flujo del mes */
    await cargarV8();
    DB.empresas.splice(0,DB.empresas.length,...emp.map(empDeFila));
    /* Versión 9: logos, cuentas para CONCAR, tipo de cambio y avisos por correo */
    await cargarV9();
    /* Versión 9.2: plan de cuentas, centros de costo y formatos de registros */
    await cargarV92();
    /* Versión 10: cumplimiento del periodo (PDT 621, pagos, IGV Justo e informe) */
    await cargarV10();
    /* Versión 11: catálogo de tributos, fraccionamientos, calendario y honorarios */
    await cargarV11();
    DB.exportaciones=exp;
    const saved={ruc:prefs().ruc,settingsBy:{},over:{},rh:{}};
    for(const c of cfg){saved.settingsBy[c.ruc]=c.ajustes;snap.cfg[c.ruc]=JSON.stringify(c.ajustes)}
    for(const a of aj){const k=`${a.ruc}-${a.periodo}`;if(a.correcciones!=null)saved.over[k]=a.correcciones;if(a.recibos!=null)saved.rh[k]=a.recibos;snap.per[k]=JSON.stringify({o:a.correcciones??null,r:a.recibos??null})}
    PL_TPL=PL_TPL||q("#sec-exportar").innerHTML;
    if(!ENGINE)ENGINE=startEngine({root:q("#sec-exportar"),empresas:DB.empresas,codigos:DB.codigos,saved,onSave:S=>{setPref("ruc",S.ruc);programarGuardado(S)},onNewEmpresa:altaDesdeExcel,onExport:registrarExportacion,onEmpresa:alCambiarEmpresa,onWorkbook:(wb,f,emp,per)=>{const n=cargarLibroValidacion(wb,f,emp,per);if(emp&&per){const pr=`${per.y}${p2(per.m)}`;ctxDesde({ruc:emp.ruc,periodo:pr},"archivo");marcarPaso(emp.ruc,pr,1,"listo",`Liquidación ${f}`)}return n}});
  }catch(err){
    DB.user=null;await sb.auth.signOut().catch(()=>{});
    mostrarLogin("Ingresaste, pero no se pudo leer la base de datos: "+mensajeError(err));if(esPausa(err))mostrarPausa();return;
  }
  q("#userEmail").textContent=DB.user.email;q("#cfgEmail").textContent=DB.user.email;
  q("#cfgUltimo").textContent=fechaHora(DB.user.last_sign_in_at);q("#cfgDb").textContent=new URL(SUPABASE_URL).host;
  q("#bannerV2").hidden=DB.v2;
  q("#boot").hidden=true;q("#app").hidden=false;
  renderPanel();renderEmpresas();renderFiltrosHistorial();renderHistorial();renderFiltrosCodigos();renderCodigos();renderSunat();renderSugerencias();renderNotas();renderCompras();
  ENGINE.empresasCambiaron();
  ctxIniciar();renderConsulta();renderParametros();renderVencimientos();renderCorreoCfg();renderTCcfg();renderMantEmpresas();cargarMantenimiento();
  {const v=new Date();v.setMonth(v.getMonth()-1);q("#tcMes").value=`${v.getFullYear()}-${p2(v.getMonth()+1)}`}
  {const per=periodoPanel();const urg=DB.empresas.filter(e=>{if(!e.activa)return false;const v=vencimiento(e.ruc,per);const x=DB.exportaciones.find(z=>z.ruc===e.ruc&&z.periodo===per);return v&&diasHasta(v)<=3&&diasHasta(v)>=-15&&!(x&&x.estado==="declarado")});
   if(urg.length)setTimeout(()=>aviso(`Atención: ${urg.length} empresa(s) vencen en 3 días o menos (${perLabel(per)}). Revisa «Próximos vencimientos» en el Panel.`),600)}
  irA(location.hash.slice(1)||"panel");
  ultimaActividad=Date.now();
}
function enlazarEventos(){
  /* inicio de sesión */
  q("#togglePass").addEventListener("click",()=>{const p=q("#loginPass"),v=p.type==="password";p.type=v?"text":"password";q("#togglePass").textContent=v?"Ocultar":"Mostrar";q("#togglePass").setAttribute("aria-label",v?"Ocultar contraseña":"Mostrar contraseña")});
  q("#loginForm").addEventListener("submit",async ev=>{
    ev.preventDefault();if(!configurado)return;
    const email=q("#loginEmail").value.trim(),pass=q("#loginPass").value,e=q("#loginErr");e.hidden=true;
    q("#loginEmail").removeAttribute("aria-invalid");q("#loginPass").removeAttribute("aria-invalid");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){q("#loginEmail").setAttribute("aria-invalid","true");e.textContent="Escribe tu usuario completo (correo electrónico).";e.className="alertbox bad";e.hidden=false;return}
    if(!pass){q("#loginPass").setAttribute("aria-invalid","true");e.textContent="Escribe tu contraseña.";e.className="alertbox bad";e.hidden=false;return}
    const b=q("#loginBtn");b.disabled=true;b.textContent="Verificando…";
    q("#loginPausa").hidden=true;
    let data,error;try{({data,error}=await sb.auth.signInWithPassword({email,password:pass}))}catch(err){error=err}
    b.disabled=false;b.textContent="Ingresar";
    if(error){
      const m=error.message||"";
      if(!/Invalid login credentials|Email not confirmed/i.test(m)&&error.status!==429&&esPausa(error)){mostrarPausa();return}
      e.textContent=/Invalid login credentials/i.test(m)?"Usuario o contraseña incorrectos.":/Email not confirmed/i.test(m)?"Este usuario aún no está confirmado. En Supabase márcalo como confirmado (Auto Confirm User).":error.status===429?"Demasiados intentos. Espera unos minutos e inténtalo de nuevo.":mensajeError(error);
      e.className="alertbox bad";e.hidden=false;q("#loginPass").select();return;
    }
    q("#loginPass").value="";await entrar(data.session);
  });
  /* navegación */
  q("#nav").addEventListener("click",e=>{const b=e.target.closest("button[data-sec]");if(b)irA(b.dataset.sec)});
  q("#menuToggle").addEventListener("click",()=>{const s=q("#sidebar");const o=s.classList.toggle("open");q("#menuToggle").setAttribute("aria-expanded",String(o))});
  addEventListener("hashchange",()=>{if(DB.user)irA(location.hash.slice(1))});
  document.addEventListener("click",e=>{
    const g=e.target.closest("[data-go]");if(g){irA(g.dataset.go);return}
    const c=e.target.closest("[data-close]");if(c){c.closest("dialog").close();return}
    const ab=e.target.closest("[data-abrir]");if(ab){ENGINE.abrirEmpresa(ab.dataset.abrir);irA("exportar");return}
    const de=e.target.closest("[data-declarar]");if(de){marcarDeclarado(+de.dataset.declarar);return}
    const ee=e.target.closest("[data-emp-edit]");if(ee){abrirFormEmpresa(ee.dataset.empEdit);return}
    const ed=e.target.closest("[data-emp-del]");if(ed){eliminarEmpresa(ed.dataset.empDel);return}
    const he=e.target.closest("[data-hist-edit]");if(he){abrirFormHist(+he.dataset.histEdit);return}
    const hd=e.target.closest("[data-hist-del]");if(hd){eliminarHist(+hd.dataset.histDel);return}
    const vc=e.target.closest("[data-ver-codigos]");if(vc){verCodigos(vc.dataset.verCodigos);return}
    const ce=e.target.closest("[data-cod-edit]");if(ce){abrirFormCodigo(+ce.dataset.codEdit);return}
    const ct=e.target.closest("[data-cod-toggle]");if(ct){cambiarEstadoCodigo(+ct.dataset.codToggle);return}
    const cd=e.target.closest("[data-cod-del]");if(cd){eliminarCodigo(+cd.dataset.codDel);return}
    const sw=e.target.closest("[data-swatch]");if(sw){elegirColor(sw.dataset.swatch);return}
    const se=e.target.closest("[data-sug-edit]");if(se){abrirSug(+se.dataset.sugEdit,"editar");return}
    const sr=e.target.closest("[data-sug-resp]");if(sr){abrirSug(+sr.dataset.sugResp,"responder");return}
    const sd=e.target.closest("[data-sug-del]");if(sd){eliminarSug(+sd.dataset.sugDel);return}
    const tl=e.target.closest("#sunatTabs button[data-libro]");if(tl){VAL.tab=tl.dataset.libro==="txt"?"txt":"ventas";renderSunat();return}
    const tc=e.target.closest("[data-txt-copy]");if(tc){const i=+tc.dataset.txtCopy;copiarTexto(VAL.txtBloques[i],q(`[data-txt-area="${i}"]`));return}
    const td=e.target.closest("[data-txt-dl]");if(td){descargarTxt(+td.dataset.txtDl);return}
    const rg=e.target.closest("[data-rec-guardar]");if(rg){guardarRecomendacion(+rg.dataset.recGuardar);return}
    const ne=e.target.closest("[data-nota-edit]");if(ne){editarNota(+ne.dataset.notaEdit);return}
    const nd=e.target.closest("[data-nota-del]");if(nd){eliminarNota(+nd.dataset.notaDel);return}
  });
  q("#logoutBtn").addEventListener("click",()=>cerrarSesion());
  q("#cfgLogout").addEventListener("click",()=>cerrarSesion());
  /* panel */
  q("#dashMes").innerHTML=MESES_UI.map((m,i)=>`<option value="${i+1}">${m}</option>`).join("");
  const prev=new Date(new Date().getFullYear(),new Date().getMonth()-1,1);
  q("#dashMes").value=prev.getMonth()+1;q("#dashAnio").value=prev.getFullYear();
  ["#dashMes","#dashAnio","#dashFiltro"].forEach(s=>q(s).addEventListener("change",renderPanel));
  /* empresas */
  q("#empNueva").addEventListener("click",()=>abrirFormEmpresa(null));
  q("#empBuscar").addEventListener("input",renderEmpresas);q("#empFiltro").addEventListener("change",renderEmpresas);
  q("#formEmpresa").addEventListener("submit",guardarEmpresa);
  q("#feRuc").addEventListener("input",()=>{empConfirmarRuc=false;q("#feAviso").hidden=true;q("#feGuardar").textContent="Guardar empresa"});
  q("#feColor").addEventListener("input",e=>elegirColor(e.target.value));
  q("#feColorHexIn").addEventListener("input",e=>{let v=e.target.value.trim().replace(/^#?/,"#");if(/^#[0-9a-f]{3}$/i.test(v))v="#"+[...v.slice(1)].map(x=>x+x).join("");
    const ok=/^#[0-9a-f]{6}$/i.test(v);e.target.classList.toggle("invalido",!ok&&e.target.value.trim().length>=4);if(ok)elegirColor(v,true)});
  q("#feNombre").addEventListener("input",()=>elegirColor(q("#feColor").value));
  /* códigos PDT PLAME */
  q("#codNuevo").addEventListener("click",()=>abrirFormCodigo(null,q("#codEmpresa").value));
  q("#codBuscar").addEventListener("input",renderCodigos);
  ["#codEmpresa","#codTipo","#codEstado"].forEach(s=>q(s).addEventListener("change",renderCodigos));
  q("#formCodigo").addEventListener("submit",guardarCodigo);
  ["#fcTipo","#fcEmpresa"].forEach(s=>q(s).addEventListener("change",ayudaCodigo));
  q("#fcCodigo").addEventListener("input",e=>{e.target.value=e.target.value.replace(/\D/g,"");ayudaCodigo()});
  /* historial */
  q("#fhMes").innerHTML=MESES_UI.map((m,i)=>`<option value="${i+1}">${m}</option>`).join("");
  q("#histNuevo").addEventListener("click",()=>abrirFormHist(null));
  q("#histCsv").addEventListener("click",csvHistorial);
  q("#histBuscar").addEventListener("input",renderHistorial);
  ["#histEmpresa","#histAnio","#histEstado"].forEach(s=>q(s).addEventListener("change",renderHistorial));
  q("#formHist").addEventListener("submit",guardarHist);
  /* validación SUNAT */
  q("#sunatFile").addEventListener("change",e=>{cargarArchivoSunat(e.target.files);e.target.value=""});
  const dzs=q("#sunatDrop");
  dzs.addEventListener("dragover",e=>{e.preventDefault();dzs.classList.add("over")});
  dzs.addEventListener("dragleave",()=>dzs.classList.remove("over"));
  dzs.addEventListener("drop",e=>{e.preventDefault();dzs.classList.remove("over");cargarArchivoSunat(e.dataTransfer.files)});
  q("#sunatEmpresa").addEventListener("change",e=>{VAL.ruc=e.target.value;cargarResultadosGuardados().then(renderSunat);renderSunat()});
  q("#sunatPeriodo").addEventListener("change",e=>{const v=e.target.value;if(/^\d{4}-\d{2}$/.test(v))VAL.periodo=v.replace("-","");renderSunat()});
  q("#sunatProbar").addEventListener("click",probarConexion);
  q("#sunatValidar").addEventListener("click",()=>validarComprobantes(false));
  q("#sunatTodo").addEventListener("click",()=>validarComprobantes(true));
  q("#sunatCancelar").addEventListener("click",()=>{VAL.cancelar=true;aviso("Deteniendo después del lote en curso…")});
  q("#sunatExcel").addEventListener("click",async()=>{const b=q("#sunatExcel");b.disabled=true;try{await excelValidacion()}finally{b.disabled=false}});
  q("#sunatAlertas").addEventListener("click",e=>{const d=e.target.closest("[data-diag]");if(!d)return;VAL.diag=VAL.diag===d.dataset.diag?"":d.dataset.diag;renderSunat();if(VAL.diag)q("#sunatTabla").closest("section").scrollIntoView({behavior:"smooth",block:"start"})});
  enlazarCompras();
  q("#sunatFiltro").addEventListener("change",renderSunat);q("#sunatBuscar").addEventListener("input",renderSunat);
  /* TXT para SUNAT */
  ["#txtLibro","#txtSoloPend"].forEach(s=>q(s).addEventListener("change",renderTxt));
  q("#txtSep").addEventListener("change",e=>{setPref("sepTxt",e.target.value);renderTxt()});
  q("#txtResCopiar").addEventListener("click",()=>copiarTexto(VAL.txtResultado,q("#txtResultado")));
  q("#txtResDl").addEventListener("click",()=>descargarTxt("res"));
  /* comentarios y recomendaciones */
  q("#notaEmpresa").addEventListener("change",e=>{NOTAS.ruc=e.target.value;renderNotas()});
  q("#notaPeriodo").addEventListener("change",e=>{const v=e.target.value;if(/^\d{4}-\d{2}$/.test(v))NOTAS.periodo=v.replace("-","");renderNotas()});
  q("#notaForm").addEventListener("submit",guardarNota);
  ["#notaFiltro","#notaTodos"].forEach(s=>q(s).addEventListener("change",renderNotas));
  q("#notaUsarActual").addEventListener("click",()=>{const o=ENGINE.observaciones();NOTAS.ruc=VAL.ruc||(o&&o.ruc)||NOTAS.ruc;NOTAS.periodo=VAL.periodo||(o&&o.periodo)||NOTAS.periodo;renderNotas()});
  /* sugerencias */
  q("#sugForm").addEventListener("submit",enviarSugerencia);
  q("#sugMensaje").addEventListener("input",e=>{q("#sugCuenta").textContent=`${e.target.value.length} / 2000`});
  q("#formSug").addEventListener("submit",guardarSug);
  q("#sugBuscar").addEventListener("input",renderSugerencias);
  ["#sugFTipo","#sugFEstado"].forEach(s=>q(s).addEventListener("change",renderSugerencias));
  document.addEventListener("change",e=>{const t=e.target.closest("[data-sug-estado]");if(t)estadoSug(+t.dataset.sugEstado,t.value);const n=e.target.closest("[data-nota-estado]");if(n)estadoNota(+n.dataset.notaEstado,n.checked)});
  /* configuración */
  q("#cfgTema").addEventListener("change",e=>{setPref("tema",e.target.value);aplicarTema()});
  q("#portadaFile").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)subirPortada(f)});
  q("#portadaQuitar").addEventListener("click",quitarPortada);
  q("#cfgInact").value=String(prefs().inactividad??30);
  q("#cfgInact").addEventListener("change",e=>setPref("inactividad",+e.target.value));
  q("#cfgBackup").addEventListener("click",copiaSeguridad);
  q("#pwForm").addEventListener("submit",cambiarClave);
  enlazarV8();enlazarV9();enlazarV91();enlazarV92();enlazarV10();enlazarV11();
}
async function iniciar(){
  aplicarTema();enlazarEventos();vigilarInactividad();
  let motivo=null;try{motivo=sessionStorage.getItem("plame-motivo");sessionStorage.removeItem("plame-motivo")}catch(e){}
  if(!configurado){mostrarLogin();return}
  if(!window.supabase||!window.XLSX||!window.JSZip){mostrarLogin("No se pudieron cargar las librerías necesarias. Revisa tu conexión a internet y recarga la página.");return}
  sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  sb.auth.onAuthStateChange(ev=>{if(ev==="SIGNED_OUT"&&DB.user&&!saliendo){saliendo=true;location.replace(location.pathname)}});
  cargarPortada();cargarFotoLogin();
  const {data}=await sb.auth.getSession();
  if(data&&data.session)await entrar(data.session);
  else mostrarLogin(motivo,"info");
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",iniciar);else iniciar();
})();
