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
const APP_VERSION="8.0.0";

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
  if(/Failed to fetch|NetworkError|network/i.test(m))return "No hay conexión con la base de datos. Revisa tu internet e inténtalo de nuevo.";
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
  return {ruc:r.ruc,nombre:r.nombre,alias:r.alias||"",lv,sab,porDefinir:lv==null,base31:!!r.base31,reglaBrutoVac:!!r.regla_bruto_vac,activa:r.activa!==false,color:esColor(r.color)?r.color.toLowerCase():null,actualizado:r.actualizado_en}};
const filaDeEmp=e=>({ruc:e.ruc,nombre:e.nombre,alias:e.alias||"",jornada_lv:e.lv,jornada_sab:e.sab,base31:!!e.base31,regla_bruto_vac:!!e.reglaBrutoVac,activa:e.activa!==false,...(DB.v2?{color:esColor(e.color)?e.color.toLowerCase():null}:{})});

/* Datos en memoria compartidos por todas las secciones */
const DB={empresas:[],exportaciones:[],codigos:[],sugerencias:[],notas:[],validaciones:new Map(),user:null,v2:false,v3:false,v4:false,v5:false,v6:false,admin:false};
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
const $=s=>document.querySelector(s);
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
      toast(nCpe?`Esta liquidación no tiene planilla ni recibos por honorarios: sus ${nCpe} comprobante(s) de ventas y compras están en «Validación SUNAT».`:"No encontré hojas de planilla ni de recibos por honorarios en este archivo (necesito una fila de títulos con DNI y nombres).");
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
  document.querySelectorAll(".tabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.tab===S.tab)));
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
document.querySelector(".tabs").addEventListener("click",e=>{const b=e.target.closest("button[data-tab]");if(!b)return;S.tab=b.dataset.tab;render()});

document.addEventListener("change",async e=>{
  const t=e.target;
  if(t.dataset.ovs){const o=overFor(t.dataset.doc);if(t.value)o[t.dataset.ovs]=t.value;else delete o[t.dataset.ovs];save();render();return}
  if(t.dataset.ov){const o=overFor(t.dataset.doc);const v=t.value===""?null:num(t.value);if(v==null)delete o[t.dataset.ov];else o[t.dataset.ov]=v;save();render();return}
  if(t.dataset.rh){const x=(S.rh[sk()]||[]).find(r=>r.id===t.dataset.id);if(x){x[t.dataset.rh]=t.dataset.rh==="monto"?r2(num(t.value)):t.value.trim();save();render()}return}
  if(t.id==="fileRH"){const f=t.files[0];if(f)importRH(await readFile(f));return}
  if(t.dataset.cc!=null){const v=t.value.replace(/\D/g,"").slice(0,4);if(t.dataset.ccmode){S.settings.conceptsCC=S.settings.conceptsCC||{};S.settings.conceptsCC[t.dataset.cc]=v}else S.settings.concepts[t.dataset.cc]=v;save();render();return}
  if(t.dataset.ccsheet!=null&&S.cc){S.cc.manual=[...document.querySelectorAll("[data-ccsheet]")].filter(x=>x.checked).map(x=>x.dataset.ccsheet);S.open={};render();return}
  if(t.id==="fileTareo"&&S.cc){const f=t.files[0];if(!f)return;let wb2;try{wb2=XLSX.read(await readFile(f),{type:"array",cellDates:true})}catch(err){toast("No se pudo leer el tareo");return}
    const tar=parseTareo(wb2);if(!tar.length){toast("No encontré una hoja de tareo con una X por día (por ejemplo «RESUMEN OCTUBRE»)");return}
    S.cc.tareo=tar;S.cc.tareoArchivo=f.name;const T=tareoActual();render();
    toast(T?`Tareo de ${MESES[T.mes-1].toLowerCase()}: ${T.trab.length} trabajador(es)`:`El tareo es de ${tar.map(x=>MESES[x.mes-1].toLowerCase()).join(", ")}: elige ese mes para usarlo`);return}
  if(t.dataset.snl){S.settings.snl[t.dataset.snl]=t.value.replace(/\D/g,"").slice(0,2);save();render();return}
  if(t.dataset.j){S.settings.jornadaManual=true;S.settings.jornada[t.dataset.j]=num(t.value);if(t.dataset.j!=="prom"){const j=S.settings.jornada,d=(j.lv>0?5:0)+(j.sab>0?1:0)+(j.dom>0?1:0);j.prom=d?r2((j.lv*5+j.sab+j.dom)/d):8}save();renderEmpresa();render();return}
  if(t.dataset.fer){S.settings.feriados[t.dataset.fer]=t.value;save();render();return}
  if(t.dataset.p4){S.settings.pens4ta=t.value;save();render();return}
});
document.addEventListener("click",async e=>{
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
    <td class="wrap" style="min-width:200px"><div class="emp-cell">${punto(c,"Color "+c.toUpperCase())}<div><b>${escH(e.nombre)}</b>${e.nueva?' <span class="chip warn">completar datos</span>':""}</div></div></td>
    <td class="wrap">${e.alias?e.alias.split("|").filter(Boolean).map(a=>`<span class="chip muted">${escH(a)}</span>`).join(""):"—"}</td>
    <td class="num">${e.lv==null?"—":e.lv}</td>
    <td class="num">${e.sab==null?"—":e.sab}</td>
    <td class="wrap">${e.porDefinir?'<span class="chip warn">jornada por definir</span>':""}${e.base31?'<span class="chip info">31 días</span>':""}${e.reglaBrutoVac?'<span class="chip info">bruto / vac. pagadas</span>':""}</td>
    <td class="num"><button class="linkbtn" data-ver-codigos="${e.ruc}" title="Ver o agregar códigos PDT PLAME de esta empresa">${n||"+"}</button></td>
    <td>${e.activa?'<span class="chip ok">Activa</span>':'<span class="chip muted">Inactiva</span>'}</td>
    <td><div class="row" style="gap:10px;flex-wrap:nowrap"><button class="linkbtn" data-emp-edit="${e.ruc}">Editar</button><button class="linkbtn bad" data-emp-del="${e.ruc}">Eliminar</button></div></td>
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="11">${DB.empresas.length?"Ninguna empresa coincide con la búsqueda.":"Aún no hay empresas. Usa «+ Nueva empresa»."}</td></tr>`;
}
let empEditando=null,empConfirmarRuc=false;
function colorLibre(){const usados=new Set(DB.empresas.map(e=>colorDe(e)));return PALETA.find(c=>!usados.has(c))||PALETA[DB.empresas.length%PALETA.length]}
function elegirColor(c){
  c=String(c).toLowerCase();if(!esColor(c))return;
  q("#feColor").value=c;q("#feColorHex").textContent=c.toUpperCase();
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
  q("#feBase31").checked=!!(e&&e.base31);q("#feRegla").checked=!!(e&&e.reglaBrutoVac);q("#feActiva").value=!e||e.activa?"1":"0";
  q("#feGuardar").textContent="Guardar empresa";
  q("#feSwatches").innerHTML=PALETA.map(c=>`<button type="button" class="swatch" style="--c:${c}" data-swatch="${c}" aria-label="Color ${c.toUpperCase()}" aria-pressed="false"></button>`).join("");
  q("#feColorWrap").hidden=!DB.v2;
  elegirColor(e?colorDe(e):colorLibre());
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
  const datos={ruc:empEditando?empEditando.ruc:ruc,nombre,alias,lv,sab,base31:q("#feBase31").checked,reglaBrutoVac:q("#feRegla").checked,activa:q("#feActiva").value==="1",color};
  const btn=q("#feGuardar");btn.disabled=true;
  try{
    const fila=filaDeEmp(datos);
    const {data,error}=empEditando
      ?await sb.from("empresas").update(fila).eq("ruc",datos.ruc).select().single()
      :await sb.from("empresas").insert(fila).select().single();
    if(error)throw error;
    const nueva=empDeFila(data);
    if(empEditando)Object.assign(empEditando,nueva,{nueva:false});else DB.empresas.push(nueva);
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
  </tr>`}).join(""):`<tr class="empty-row"><td colspan="12">${DB.exportaciones.length?"Ningún registro coincide con los filtros.":"Aún no hay exportaciones. Se registran solas al descargar el ZIP en «Exportar PLAME»."}</td></tr>`;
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
  col.nombre=buscar(t=>/RAZON SOCIAL/.test(t));
  col.total=-1;for(let c=0;c<ncol;c++)if(/(IMPORTE TOTAL|TOTAL CP)$/.test(L[c])&&!excl.test(L[c]))col.total=c;
  col.tc=buscar(t=>/TIPO (DE )?CAMBIO/.test(t));
  col.corr=buscar(t=>/CORRELATIVO|CODIGO UNICO|\bCUO\b|\bCAR\b/.test(t));
  const faltan=["fecha","tipo","serie","numero","total"].filter(k=>col[k]<0);
  if(faltan.length)return {error:`no encontré las columnas: ${faltan.join(", ")}`,filas:[],L,h0,d0};
  const filas=[];
  for(let i=d0;i<aoa.length;i++){
    const r=aoa[i]||[];const tv=r[col.tipo];if(!esCodigo(tv))continue;
    const tipoRaw=String(tv).trim();
    const serie=String(r[col.serie]??"").trim().toUpperCase(),numero=String(r[col.numero]??"").trim().replace(/\.0+$/,"");
    if(!serie||!numero||!/\d/.test(numero))continue;
    const tipo=/^R/.test(tipoRaw)?tipoRaw:tipoRaw.padStart(2,"0");
    filas.push({fila:i+1,corr:col.corr>=0?String(r[col.corr]??"").trim():"",fecha:fechaTxt(r[col.fecha]),tipo,serie,numero:numero.replace(/^0+(?=\d)/,""),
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
const resultadoDe=f=>{const p=paraSunat(f);if(p.motivo)return {resultado:"no_validable",detalle:p.motivo};const g=DB.validaciones.get(p.clave);return g||{resultado:"pendiente",detalle:""}};

/* Cargar una liquidación o un registro de CONCAR en esta sección (desde aquí o desde «Exportar PLAME»).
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
  if(VAL.tab!=="txt")VAL.tab=res.ventas.length?"ventas":"compras";
  const nv=VAL.libros.ventas.length,nc=VAL.libros.compras.length;
  const av=q("#cpeAviso");if(av){av.hidden=false;av.innerHTML=`Comprobantes listos para validar: <b>${nv}</b> de venta y <b>${nc}</b> de compra. <button class="linkbtn" data-go="sunat">Ir a «Validación SUNAT» →</button>`}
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
      msgs.push(`${file.name}: ${res.ventas.length?res.ventas.length+" venta(s)":""}${res.ventas.length&&res.compras.length?" y ":""}${res.compras.length?res.compras.length+" compra(s)":""}`);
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
      for(const x of data)DB.validaciones.set(`${x.libro}|${x.ruc_emisor}|${x.cod_comp}|${x.serie}|${x.numero}`,{resultado:x.resultado,detalle:x.detalle,estadoCp:x.estado_cp,estadoRuc:x.estado_ruc,condDomiRuc:x.cond_domicilio,observaciones:x.observaciones||[],validadoEn:x.validado_en});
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
async function validarComprobantes(todos){
  if(VAL.corriendo)return;
  const lista=VAL.libros[VAL.tab].filter(f=>{const p=paraSunat(f);if(p.motivo)return false;if(todos)return true;const g=DB.validaciones.get(p.clave);return !g||g.resultado==="error"});
  const vistos=new Set();const unicos=lista.filter(f=>{const k=paraSunat(f).clave;if(vistos.has(k))return false;vistos.add(k);return true});
  const noVal=VAL.libros[VAL.tab].filter(f=>paraSunat(f).motivo);
  if(noVal.length&&DB.v3)guardarResultados(noVal.map(f=>filaGuardar(f,{resultado:"no_validable",detalle:paraSunat(f).motivo})));
  if(!unicos.length){aviso(todos?"No hay comprobantes que SUNAT pueda validar en este registro.":"No hay comprobantes pendientes: usa «Volver a validar todo» para consultarlos de nuevo.");return}
  if(todos&&unicos.length>20&&!await confirmar("Volver a validar",`Se consultarán ${unicos.length} comprobantes en SUNAT otra vez. Puede tardar unos minutos.`,"Validar"))return;
  VAL.corriendo=true;VAL.cancelar=false;let hechos=0,errores=0;renderSunat();
  try{
    for(let i=0;i<unicos.length&&!VAL.cancelar;i+=LOTE_SUNAT){
      const lote=unicos.slice(i,i+LOTE_SUNAT);
      const r=await llamarSunat({comprobantes:lote.map(f=>paraSunat(f).req)});
      const guardar=[];
      for(const x of r.resultados||[]){
        const f=lote.find(z=>paraSunat(z).clave===x.id);if(!f)continue;
        const c=clasificar(x);if(c.resultado==="error")errores++;
        const v={...c,estadoCp:x.estadoCp??null,estadoRuc:x.estadoRuc??null,condDomiRuc:x.condDomiRuc??null,observaciones:x.observaciones||[],validadoEn:r.consultadoEn||new Date().toISOString()};
        DB.validaciones.set(x.id,v);guardar.push(filaGuardar(f,v));
      }
      await guardarResultados(guardar);
      hechos+=lote.length;VAL.progreso=`${hechos} de ${unicos.length}`;renderSunat();
    }
    {const cc=contarSunat(VAL.tab);aviso(VAL.cancelar?`Validación detenida: ${hechos} de ${unicos.length} consultados.`:`Validación terminada: ${hechos} comprobante(s) consultados${errores?`, ${errores} con error (puedes reintentarlos)`:""}.${cc.observado+cc.error+cc.no_validable?" Revisa el recuadro «Alertas» para ver por qué.":""}`)}
  }catch(err){aviso(err.message);VAL.conexion={configurado:false,mensaje:err.message}}
  finally{VAL.corriendo=false;VAL.progreso="";renderSunat();if(VAL.tab==="ventas")marcarVentasValidadas()}
}
function filaGuardar(f,v){
  const p=paraSunat(f);
  return {ruc_empresa:VAL.ruc,periodo:VAL.periodo,libro:f.libro,ruc_emisor:p.emisor||"",cod_comp:p.codComp,serie:f.serie,numero:f.numero,fecha_emision:f.fecha,
    monto:Math.abs(f.total),razon_social:f.nombre.slice(0,200),estado_cp:v.estadoCp??null,estado_ruc:v.estadoRuc??null,cond_domicilio:v.condDomiRuc??null,
    observaciones:v.observaciones||[],resultado:v.resultado,detalle:(v.detalle||"").slice(0,500),validado_en:v.validadoEn||new Date().toISOString()};
}
function contarSunat(libro){const c={total:0,valido:0,observado:0,error:0,no_validable:0,pendiente:0};for(const f of VAL.libros[libro]){c.total++;c[resultadoDe(f).resultado]++}return c}
function renderSunat(){
  if(!DB.user)return;
  const se=q("#sunatEmpresa");const va=VAL.ruc;
  se.innerHTML=`<option value="">Elige la empresa</option>`+DB.empresas.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre)).map(e=>`<option value="${e.ruc}">${escH(e.nombre)} · ${e.ruc}</option>`).join("");se.value=va;
  const e=DB.empresas.find(x=>x.ruc===VAL.ruc);
  q("#sunatTitulo").innerHTML=e?`${punto(colorDe(e))} ${escH(e.nombre)}`:"Validación de comprobantes";
  q("#sunatPeriodo").value=VAL.periodo?`${VAL.periodo.slice(0,4)}-${VAL.periodo.slice(4)}`:"";
  const ar=VAL.archivos||{};q("#sunatArchivo").textContent=ar.ventas||ar.compras?[ar.ventas&&`Ventas: ${ar.ventas}`,ar.compras&&`Compras: ${ar.compras}`].filter(Boolean).join(" · "):"Arrastra aquí la liquidación o los registros de ventas y compras de CONCAR (.xlsx); puedes elegir varios a la vez";
  q("#sunatV3").hidden=DB.v3;
  const cx=VAL.conexion;const ce=q("#sunatConexion");
  ce.className="chip "+(cx==null?"muted":cx.configurado?"ok":"bad");ce.textContent=cx==null?"Conexión sin probar":cx.configurado?"SUNAT conectado":"SUNAT sin conectar";ce.title=cx?cx.mensaje:"";
  const cm=q("#sunatConexionMsg");cm.hidden=!(cx&&!cx.configurado&&cx.mensaje);if(!cm.hidden)cm.innerHTML=`<b>No se pudo conectar con SUNAT.</b> ${escH(cx.mensaje)}`;
  const hay=VAL.libros.ventas.length+VAL.libros.compras.length;
  q("#sunatVacio").hidden=!!hay;q("#sunatTrabajo").hidden=!hay;
  q("#sunatHojas").textContent=hay?`Hojas leídas: ${VAL.hojas.ventas||"sin registro de ventas"} · ${VAL.hojas.compras||"sin registro de compras"}`:"";
  if(!hay)return;
  const vTxt=VAL.tab==="txt";q("#sunatVistaLibro").hidden=vTxt;q("#sunatVistaTxt").hidden=!vTxt;
  if(vTxt){qa("#sunatTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.libro==="txt")));
    q("#cTabVentas").textContent=VAL.libros.ventas.length;q("#cTabCompras").textContent=VAL.libros.compras.length;renderTxt();return}
  const cv=contarSunat("ventas"),cc=contarSunat("compras"),c=contarSunat(VAL.tab);
  q("#cTabVentas").textContent=cv.total;q("#cTabVentas").className="count"+(cv.observado||cv.error?" warn":"");
  q("#cTabCompras").textContent=cc.total;q("#cTabCompras").className="count"+(cc.observado||cc.error?" warn":"");
  qa("#sunatTabs button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.libro===VAL.tab)));
  const kpi=(t,v,s,cl)=>`<div><div class="eyebrow">${t}</div><div class="v"${cl?` style="color:var(--${cl})"`:""}>${v}</div><div class="s">${s}</div></div>`;
  q("#sunatKpis").innerHTML=kpi("Comprobantes",c.total,VAL.tab==="ventas"?"emitidos por la empresa":"recibidos de proveedores")
    +kpi("Válidos, activos y habidos",c.valido,c.total?Math.round(c.valido/c.total*100)+"% del registro":"—","ok")
    +kpi("Observados",c.observado,"anulados, no existen, de baja o no habidos",c.observado?"bad":"")
    +kpi("Pendientes / con error",c.pendiente+c.error,c.error?`${c.error} con error de consulta`:"sin consultar todavía",c.error?"warn":"")
    +kpi("No validables",c.no_validable,"tickets, servicios públicos o sin RUC");
  renderAlertasSunat(VAL.tab);
  q("#sunatValidar").disabled=VAL.corriendo||!(c.pendiente+c.error);q("#sunatTodo").disabled=VAL.corriendo;
  q("#sunatValidar").textContent=VAL.corriendo?`Validando… ${VAL.progreso||""}`:`Validar con SUNAT (${c.pendiente+c.error})`;
  q("#sunatCancelar").hidden=!VAL.corriendo;
  const fil=q("#sunatFiltro").value,t=q("#sunatBuscar").value.trim().toUpperCase();
  const filas=VAL.libros[VAL.tab].map(f=>({f,r:resultadoDe(f),p:paraSunat(f)})).filter(({f,r})=>(!fil||r.resultado===fil||(fil==="pendiente"&&r.resultado==="error"))&&(!t||`${f.serie}-${f.numero} ${f.doc} ${f.nombre}`.toUpperCase().includes(t))&&(!VAL.diag||diagnosticos(r).includes(VAL.diag)));
  const est=(cod,tabla,okv)=>cod==null||cod===""?'<span class="note">—</span>':`<span class="chip ${String(cod)===okv||(okv==="1"&&String(cod)==="3")?"ok":"bad"}">${escH(tabla[cod]||cod)}</span>`;
  q("#sunatCabeceraDoc").textContent=VAL.tab==="ventas"?"Cliente":"Proveedor";
  VAL.vista=filas;
  const mini=(cod,tabla,okv,etq)=>cod==null||cod===""?`<span class="mini muted" title="${etq}: sin consultar">—</span>`:`<span class="mini ${String(cod)===okv||(okv==="1"&&String(cod)==="3")?"ok":"bad"}" title="${etq}">${escH(tabla[cod]||cod)}</span>`;
  q("#sunatTabla").innerHTML=filas.length?filas.map(({f,r,p},i)=>{const [cl,tx]=RES_CHIP[r.resultado];const dg=r.resultado!=="valido"&&r.resultado!=="pendiente"?diagnosticos(r):[];return `<tr class="cpe-fila${r.resultado==="observado"?" flag":""}" tabindex="0" data-cpe="${i}">
    <td class="sticky-c"><b class="mono">${escH(f.serie)}-${escH(f.numero)}</b><div class="note"><span title="${escH(TIPO_CP[f.tipo]||"")}">${escH(f.tipo)}</span> · ${escH(f.corr||"fila "+f.fila)}</div></td>
    <td class="mono">${escH(f.fecha)}</td>
    <td class="cpe-nombre"><span class="ell" title="${escH(f.nombre)}">${escH(f.nombre)}</span><div class="note mono">${escH(f.doc)}</div></td>
    <td class="num">${money(f.total)}${p.convertido?`<div class="note">T.C. ${f.tc}</div>`:""}</td>
    <td class="cpe-sunat">${mini(r.estadoCp,CP_TXT,"1","Estado del comprobante")} ${mini(r.estadoRuc,RUC_TXT,"00","Estado del contribuyente")} ${mini(r.condDomiRuc,DOM_TXT,"00","Condición del domicilio")}</td>
    <td class="cpe-res"><span class="chip ${cl}">${tx}</span>${dg.map(k=>`<div class="diag-t" title="${escH(DIAG_INFO[k].porque)}">${escH(DIAG_INFO[k].titulo)}</div>`).join("")}</td>
    <td><button class="linkbtn" type="button" data-cpe="${i}">Ver</button></td></tr>`}).join(""):`<tr class="empty-row"><td colspan="7">${VAL.libros[VAL.tab].length?"Ningún comprobante coincide con el filtro.":`No se encontró el registro de ${VAL.tab} en esta liquidación.`}</td></tr>`;
}
/* Excel de la validación con el formato «EMPRESA - VALIDACION DE COMPROBANTES - MES»: franja y cabecera naranja, tabla con bordes */
async function excelValidacion(){
  const libros=["ventas","compras"].filter(l=>VAL.libros[l].length);
  if(!libros.length){aviso("Primero carga una liquidación con ventas o compras");return}
  const e=DB.empresas.find(x=>x.ruc===VAL.ruc);const nombre=(e?e.nombre:VAL.ruc).toUpperCase();const mes=MES_MAYUS(VAL.periodo);
  const hojas=libros.map(l=>{
    const datos=VAL.libros[l].map(f=>{const r=resultadoDe(f),p=paraSunat(f);
      const obs=r.resultado==="valido"?"":[...diagnosticos(r).map(k=>DIAG_INFO[k].titulo),r.detalle,...(r.observaciones||[])].filter((x,i,a)=>x&&a.indexOf(x)===i).join(" · ");
      return {r,fila:[p.emisor||f.doc,f.tipo.replace(/^0(?=\d)/,""),f.serie,f.numero,f.fecha,f.total,CP_TXT[r.estadoCp]||"",RUC_TXT[r.estadoRuc]||"",DOM_TXT[r.condDomiRuc]||"",obs]}});
    const conObs=datos.some(d=>d.fila[9]);
    const cols=[{h:"RUC",w:14,tipo:"entero"},{h:"Tipo Comprobante",w:14,tipo:"entero"},{h:"Serie",w:9},{h:"Nro Comprobante",w:14,tipo:"entero"},{h:"Fecha Emisión",w:12,tipo:"fecha"},{h:"Importe Total",w:15,tipo:"importe"},
      {h:"Estado Comprobante",w:15},{h:"Estado Contribuyente",w:15},{h:"Condición Domicilio",w:14},...(conObs?[{h:"Observaciones",w:46,al:"left",wrap:true}]:[])];
    return {nombre:l==="ventas"?"VENTAS":"COMPRAS",titulo:`${nombre} - VALIDACION DE ${l==="ventas"?"COMPROBANTES":"COMPRAS"} - ${mes}`,cols,
      filas:datos.map(d=>conObs?d.fila:d.fila.slice(0,9)),
      color:(k,i)=>{const r=datos[k].r;if(i>=6&&i<=8&&r.resultado==="observado"){const v=[r.estadoCp,r.estadoRuc,r.condDomiRuc][i-6];const ok=i===6?["1","3"].includes(String(v)):v==="00";return v!=null&&!ok?XL.rojo:null}
        if(i===9&&datos[k].fila[9])return r.resultado==="observado"?XL.rojo:XL.ambar;return null}};
  });
  await exportarFormato(`VALIDACION_SUNAT_${nombreArchivo(e?e.nombre:VAL.ruc)}_${VAL.periodo}.xlsx`,hojas);
}
/* ---------- 8c-bis. Excel con formato: título en franja naranja, cabecera naranja y tabla con bordes ----------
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
async function exportarFormato(archivo,hojas){
  let ExcelJS=null;
  try{ExcelJS=await cargarExcelJS()}catch(err){ExcelJS=null}
  if(!ExcelJS){exportarSinFormato(archivo,hojas);aviso("Se descargó el Excel sin colores: no se pudo cargar el generador con formato (revisa tu internet).");return}
  const wb=new ExcelJS.Workbook();wb.creator="INORDER - Equipo Contable";wb.created=new Date();
  for(const H of hojas){
    const n=H.cols.length,f=(o={})=>({name:XL.fuente,size:10,...o});
    const ws=wb.addWorksheet(H.nombre.slice(0,31),{views:[{state:"frozen",ySplit:H.subtitulo?4:3,showGridLines:false}],pageSetup:{orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0}});
    ws.columns=H.cols.map(c=>({width:c.w||14}));
    ws.mergeCells(1,1,1,n);const t=ws.getCell(1,1);
    t.value=H.titulo;t.font=f({size:12,bold:true,color:{argb:XL.blanco}});t.fill={type:"pattern",pattern:"solid",fgColor:{argb:XL.naranja}};t.alignment={horizontal:"center",vertical:"middle",wrapText:true};ws.getRow(1).height=32;
    let hr=3;
    if(H.subtitulo){ws.mergeCells(2,1,2,n);const s=ws.getCell(2,1);s.value=H.subtitulo;s.font=f({size:9,italic:true,color:{argb:"FF595959"}});s.alignment={horizontal:"center",wrapText:true};ws.getRow(2).height=18;ws.getRow(3).height=6;hr=4}
    else ws.getRow(2).height=10;
    const cab=ws.getRow(hr);
    H.cols.forEach((c,i)=>{const x=cab.getCell(i+1);x.value=c.h;x.font=f({bold:true,color:{argb:XL.blanco}});x.fill={type:"pattern",pattern:"solid",fgColor:{argb:XL.naranja}};x.alignment={horizontal:"center",vertical:"middle",wrapText:true}});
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
  else if(r.resultado==="pendiente")out.push("pendiente");
  else if(r.resultado==="observado"){
    const cp=String(r.estadoCp??"");
    if(cp==="0")out.push("obs_noexiste");else if(cp==="2")out.push("obs_anulado");else if(cp==="4")out.push("obs_noautorizado");
    if(r.estadoRuc&&r.estadoRuc!=="00")out.push("obs_ruc");
    if(r.condDomiRuc&&r.condDomiRuc!=="00")out.push("obs_domicilio");
    if(!out.length)out.push("err_sunat");
  }
  return out;
}
function renderAlertasSunat(libro){
  const box=q("#sunatAlertas");const cuenta={};
  for(const f of VAL.libros[libro])for(const k of diagnosticos(resultadoDe(f)))cuenta[k]=(cuenta[k]||0)+1;
  const claves=Object.keys(cuenta).sort((a,b)=>DIAG_ORDEN[DIAG_INFO[a].nivel]-DIAG_ORDEN[DIAG_INFO[b].nivel]||cuenta[b]-cuenta[a]);
  if(VAL.diag&&!cuenta[VAL.diag])VAL.diag="";
  box.hidden=!claves.length;if(!claves.length){box.innerHTML="";return}
  const sinValidar=claves.filter(k=>k!=="pendiente").reduce((s,k)=>s+cuenta[k],0);
  box.innerHTML=`<div class="alertas-head"><div><h2>Alertas de la validación</h2><p class="note" style="margin:2px 0 0">${sinValidar?`${sinValidar} comprobante(s) con observaciones o que no se pudieron validar. Cada grupo explica la causa probable y qué hacer.`:"Comprobantes pendientes de consultar."}</p></div>
    ${VAL.diag?`<button type="button" class="btn ghost sm" data-diag="">Mostrar todos</button>`:""}</div>
    <div class="alertas-lista">${claves.map(k=>{const D=DIAG_INFO[k];return `<article class="alerta alerta-${D.nivel}${VAL.diag===k?" activa":""}">
      <div class="alerta-head"><span class="chip ${D.nivel}">${cuenta[k]}</span><b>${escH(D.titulo)}</b>
        <button type="button" class="linkbtn" data-diag="${k}" aria-pressed="${VAL.diag===k}">${VAL.diag===k?"Mostrando":"Ver comprobantes"}</button></div>
      <p>${escH(D.porque)}</p><p class="note"><b>Qué hacer:</b> ${escH(D.accion)}</p></article>`}).join("")}</div>`;
}

/* ---------- 8e. Registro de Compras: Excel de CONCAR (Formato 8.1) frente al TXT del Validador de SUNAT ----------
   Los archivos se leen solo en el navegador; no se modifican ni se envían a otros servicios.
   Se comparan por RUC del proveedor + tipo + serie + número; luego la fecha y el importe (con tolerancia).
   Las fórmulas y macros del Excel no se ejecutan: se leen solo los valores guardados. */
const RC={excel:null,txt:null,res:null,orden:{col:"corr",dir:1},guardado:null,historial:[]};
const RC_MAX_EXCEL=15*1024*1024,RC_MAX_TXT=5*1024*1024;
const RC_RES={
  coincide:["ok","Coincide / Validado"],
  dif_importe:["bad","Diferencia de importe"],
  dif_fecha:["bad","Diferencia de fecha"],
  observado:["bad","Estado observado"],
  duplicado:["warn","Duplicado"],
  no_txt:["warn","No encontrado en TXT"],
  solo_txt:["warn","Solo en TXT"],
  incompleto:["warn","Datos incompletos"]
};
const RC_FLAG={dup_excel:"Clave repetida en el Excel",dup_txt:"Clave repetida en el TXT",dif_importe:"Importe distinto",dif_fecha:"Fecha distinta",observado:"Estado o condición observada",moneda:"Importe comparado en moneda extranjera (importe ÷ tipo de cambio)"};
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

/* ---- Lectura del Registro de Compras (Excel) ---- */
function leerRegistroCompras(wb){
  const meta=(wb.Workbook&&wb.Workbook.Sheets)||[];
  const vis=wb.SheetNames.filter(n=>{const m=meta.find(x=>x.name===n);return !(m&&m.Hidden)});
  let hoja=null,hayVentas=false;
  for(const n of vis){const l=libroDeHoja(wb,n,"",vis.length===1);if(l==="compras"){hoja=n;break}if(l==="ventas")hayVentas=true}
  if(!hoja&&hayVentas)throw new Error("El Excel es un Registro de Ventas (Formato 14.1). Aquí va el Registro de Compras (Formato 8.1).");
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
      campos:etiquetas.map((e,c)=>[e,String(t[c]??"").trim()])};
    if(typeof r[col.numero]==="number"&&/^0/.test(String(t[col.numero])))f.numero=String(t[col.numero]);
    const falta=[];if(!/^\d{11}$/.test(f.doc.replace(/\D/g,"")))falta.push("RUC del proveedor");if(!f.serie)falta.push("serie");if(!f.numero)falta.push("número");if(!f.fecha)falta.push("fecha de emisión");
    f.falta=falta;f.clave=falta.some(x=>x!=="fecha de emisión")?"":rcClave(f.doc,f.tipo,f.serie,f.numero);
    if(falta.length)problemas.push(`Fila ${i+1}: falta ${falta.join(", ")}`);
    filas.push(f);
  }
  if(!filas.length)throw new Error("El Excel tiene las columnas del Formato 8.1, pero ninguna fila de comprobantes.");
  return {hoja:hoja.trim(),ruc,razon,periodo,moneda,etiquetas,filas,problemas,primeraFila:d0+1};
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
    if(!/^\d{11}$/.test(ruc))malo.push("RUC inválido");
    if(!/^[0-9A-Z]{1,2}$/i.test(tipo))malo.push("tipo inválido");
    if(!serie)malo.push("sin serie");if(!numero)malo.push("sin número");
    const fN=fechaTxt(fecha);
    {const m=fN.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);const dt=m&&new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));if(!m||dt.getUTCDate()!==+m[1]||dt.getUTCMonth()!==+m[2]-1)malo.push(`fecha inválida (${fecha||"vacía"})`)}
    const imp=rcImporte(importe);if(imp==null)malo.push("importe inválido");
    if(malo.length){errores.push({n,msg:malo.join(", "),l});continue}
    ok.push({linea:n,ruc,tipo,serie,numero,fecha,fechaN:fN,importe:imp,importeOrig:importe,estado:estado.toUpperCase(),condicion:condicion.toUpperCase(),domicilio:domicilio.toUpperCase(),extra:p.slice(9).filter(Boolean),clave:rcClave(ruc,tipo,serie,numero)});
  }
  if(!ok.length)throw new Error(`Ninguna línea del TXT tiene el formato esperado${errores.length?` (línea ${errores[0].n}: ${errores[0].msg})`:""}.`);
  /* periodo más frecuente de las fechas */
  const per={};for(const x of ok){const k=x.fechaN.slice(6)+x.fechaN.slice(3,5);per[k]=(per[k]||0)+1}
  const periodo=Object.entries(per).sort((a,b)=>b[1]-a[1])[0][0];
  return {lineas:ok,errores,periodo};
}

/* ---- Validación cruzada ---- */
function validarCruce(){
  const E=RC.excel.filas,X=RC.txt.lineas,tol=Math.max(0,+q("#rcTol").value||0);
  const porClave=new Map();for(const x of X){if(!porClave.has(x.clave))porClave.set(x.clave,[]);porClave.get(x.clave).push(x)}
  const enExcel={};for(const f of E)if(f.clave)enExcel[f.clave]=(enExcel[f.clave]||0)+1;
  const res=[];
  for(const f of E){
    const xs=f.clave?porClave.get(f.clave)||[]:[],x=xs[0],flags=[];
    const fila={origen:"excel",fila:f.fila,corr:f.corr,ruc:f.doc.replace(/\D/g,"")||f.doc,proveedor:f.nombre,tipo:f.tipo,serie:f.serie,numero:f.numero,
      fechaX:f.fecha||f.fechaOrig,fechaT:"",totalX:f.total,totalT:null,dif:null,estado:"",condicion:"",domicilio:"",lineas:xs.map(z=>z.linea),clave:f.clave,tc:f.tc,falta:f.falta};
    if(!f.clave){fila.resultado="incompleto";fila.flags=flags;fila.nota=`Falta ${f.falta.join(", ")}`;res.push(fila);continue}
    if(enExcel[f.clave]>1)flags.push("dup_excel");
    if(xs.length>1)flags.push("dup_txt");
    if(x){
      Object.assign(fila,{fechaT:x.fechaN,totalT:x.importe,estado:x.estado,condicion:x.condicion,domicilio:x.domicilio});
      const a=Math.abs(f.total),b=Math.abs(x.importe);let d=Math.round((a-b)*100)/100;
      if(Math.abs(d)>tol+1e-9&&f.tc>1.2){const d2=Math.round((a/f.tc-b)*100)/100;if(Math.abs(d2)<=tol+1e-9){d=d2;flags.push("moneda")}}
      fila.dif=d;
      if(Math.abs(d)>tol+1e-9)flags.push("dif_importe");
      if(f.fecha&&x.fechaN!==f.fecha)flags.push("dif_fecha");
      if(!RC_OK.estado.includes(x.estado)||!RC_OK.condicion.includes(x.condicion)||!RC_OK.domicilio.includes(x.domicilio))flags.push("observado");
    }
    fila.flags=flags;
    fila.resultado=flags.includes("dup_excel")||flags.includes("dup_txt")?"duplicado":!x?"no_txt":flags.includes("dif_importe")?"dif_importe":flags.includes("dif_fecha")?"dif_fecha":flags.includes("observado")?"observado":"coincide";
    res.push(fila);
  }
  const dupTxt={};for(const x of X)dupTxt[x.clave]=(dupTxt[x.clave]||0)+1;
  for(const x of X){if(enExcel[x.clave])continue;
    const flags=dupTxt[x.clave]>1?["dup_txt"]:[];
    if(!RC_OK.estado.includes(x.estado)||!RC_OK.condicion.includes(x.condicion)||!RC_OK.domicilio.includes(x.domicilio))flags.push("observado");
    res.push({origen:"txt",fila:null,corr:"",ruc:x.ruc,proveedor:"",tipo:x.tipo,serie:x.serie,numero:x.numero,fechaX:"",fechaT:x.fechaN,totalX:null,totalT:x.importe,dif:null,
      estado:x.estado,condicion:x.condicion,domicilio:x.domicilio,lineas:[x.linea],clave:x.clave,flags,resultado:flags.includes("dup_txt")?"duplicado":"solo_txt"});
  }
  /* nombre del proveedor para los que solo están en el TXT, si aparece en otra fila del registro */
  const nom={};for(const f of E)if(f.nombre)nom[f.doc.replace(/\D/g,"")]=f.nombre;
  for(const r of res)if(!r.proveedor&&nom[r.ruc])r.proveedor=nom[r.ruc];
  return {filas:res,tol,validadoEn:ahoraTxt(),usuario:DB.user?DB.user.email:"",resumen:resumenCruce(res,E.length,X.length)};
}
function resumenCruce(res,nE,nX){
  const c=k=>res.filter(r=>r.resultado===k).length,fl=k=>res.filter(r=>r.flags.includes(k)).length;
  const coinc=c("coincide");
  return {excel:nE,txt:nX,coincide:coinc,pct:nE?Math.round(coinc/nE*1000)/10:0,dif_importe:fl("dif_importe"),dif_fecha:fl("dif_fecha"),no_txt:c("no_txt"),solo_txt:c("solo_txt"),
    duplicado:res.filter(r=>r.flags.includes("dup_excel")||r.flags.includes("dup_txt")).length,observado:fl("observado"),incompleto:c("incompleto")};
}

/* ---- Carga de archivos ---- */
function rcExt(f,exts){return exts.some(e=>f.name.toLowerCase().endsWith(e))}
async function rcCargarExcel(file){
  const info=q("#rcExcelInfo");
  try{
    if(!rcExt(file,[".xlsx",".xlsm",".xls"]))throw new Error("El archivo debe ser un Excel (.xlsx, .xlsm o .xls).");
    if(!file.size)throw new Error("El archivo está vacío.");
    if(file.size>RC_MAX_EXCEL)throw new Error(`El archivo pesa ${(file.size/1048576).toFixed(1)} MB; el máximo es 15 MB.`);
    let wb;try{wb=XLSX.read(new Uint8Array(await file.arrayBuffer()),{type:"array",cellDates:true,cellFormula:false,bookVBA:false})}catch(e){throw new Error("No se pudo abrir: ¿es un Excel válido?")}
    const r=leerRegistroCompras(wb);
    RC.excel={...r,archivo:file.name,cargadoEn:ahoraTxt(),tam:file.size};RC.res=null;RC.guardado=null;
    if(r.ruc&&DB.empresas.some(e=>e.ruc===r.ruc))ctxDesde({ruc:r.ruc,periodo:r.periodo},"compras");
    aviso(`Registro de Compras: ${r.filas.length} comprobante(s) leídos`);
  }catch(err){RC.excel=null;RC.res=null;info.hidden=false;info.className="rc-info bad";info.textContent=err.message;q("#rcExcelNombre").textContent=file.name;aviso(err.message);renderCompras(true);return}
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
    RC.txt={...r,archivo:file.name,cargadoEn:ahoraTxt(),tam:file.size};RC.res=null;RC.guardado=null;
    aviso(`Validador: ${r.lineas.length} línea(s) leídas${r.errores.length?`, ${r.errores.length} con error`:""}`);
  }catch(err){RC.txt=null;RC.res=null;info.hidden=false;info.className="rc-info bad";info.textContent=err.message;q("#rcTxtNombre").textContent=file.name;aviso(err.message);renderCompras(true);return}
  renderCompras();
}
async function rcValidar(){
  if(!RC.excel||!RC.txt){aviso(!RC.excel&&!RC.txt?"Carga el Registro de Compras y el TXT del validador":!RC.excel?"Falta cargar el Registro de Compras (Excel)":"Falta cargar el TXT del validador");return}
  RC.res=validarCruce();RC.guardado=null;RC.orden={col:"corr",dir:1};
  renderCompras();
  const s=RC.res.resumen;aviso(`Validación lista: ${s.coincide} de ${s.excel} coinciden (${s.pct}%)`);
  await rcGuardarHistorial();
}
async function rcGuardarHistorial(){
  if(!DB.v5||!RC.res)return;
  const e=rcEmpresa();
  const fila={ruc_empresa:RC.excel.ruc||(e&&e.ruc)||"",razon_social:(e&&e.nombre)||RC.excel.razon||"",periodo:RC.excel.periodo||RC.txt.periodo,archivo_excel:RC.excel.archivo,archivo_txt:RC.txt.archivo,
    cargado_excel_en:RC.excel.cargadoEn,cargado_txt_en:RC.txt.cargadoEn,tolerancia:RC.res.tol,resumen:{...RC.res.resumen,errores_txt:RC.txt.errores.length,problemas_excel:RC.excel.problemas.length},
    resultados:RC.res.filas.slice(0,5000).map(({falta,...r})=>r),usuario_email:DB.user.email};
  if(!/^\d{11}$/.test(fila.ruc_empresa)||!/^\d{6}$/.test(fila.periodo)){aviso("Validación lista, pero no se guardó en el historial: el Excel no indica el RUC o el periodo de la empresa.");return}
  const {data,error}=await sb.from("validaciones_compras").insert(fila).select("id,ruc_empresa,razon_social,periodo,archivo_excel,archivo_txt,cargado_excel_en,cargado_txt_en,tolerancia,resumen,usuario_id,usuario_email,creado_en").single();
  if(error){aviso("Los resultados se muestran, pero no se pudieron guardar en el historial: "+mensajeError(error));return}
  RC.historial.unshift(data);RC.guardado=data.id;renderRcHistorial();renderCtx();renderVencimientos();
}
function rcEmpresa(){const ruc=(RC.excel&&RC.excel.ruc)||(RC.res&&RC.res.ruc);return ruc?DB.empresas.find(x=>x.ruc===ruc):null}

/* ---- Filtros, orden y tabla ---- */
const RC_COLS=[["corr","Correlativo"],["ruc","RUC"],["proveedor","Proveedor"],["tipo","Tipo"],["serie","Serie"],["numero","Número"],["fechaX","Fecha Excel"],["fechaT","Fecha TXT"],
  ["totalX","Total Excel","num"],["totalT","Total TXT","num"],["estado","Estado"],["condicion","Contribuyente"],["domicilio","Domicilio"],["resultado","Resultado"]];
function rcFiltrar(){
  if(!RC.res)return [];
  const fr=q("#rcFRes").value,fp=nrm(q("#rcFProv").value),ft=q("#rcFTipo").value,fd=q("#rcFDesde").value,fh=q("#rcFHasta").value,fb=q("#rcFBuscar").value.trim().toUpperCase().replace(/\s+/g,"");
  return RC.res.filas.filter(r=>{
    if(fr){if(fr==="duplicado"?!(r.flags.includes("dup_excel")||r.flags.includes("dup_txt")):fr==="dif_importe"||fr==="dif_fecha"||fr==="observado"?!r.flags.includes(fr):r.resultado!==fr)return false}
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
function rcCelda(r,k){
  const dif=(k==="fechaX"||k==="fechaT")&&r.flags.includes("dif_fecha")||(k==="totalX"||k==="totalT")&&r.flags.includes("dif_importe");
  const est=k==="estado"||k==="condicion"||k==="domicilio";
  let v=r[k],html;
  if(k==="totalX"||k==="totalT")html=v==null?'<span class="note">—</span>':money(v)+(k==="totalT"&&r.dif&&r.flags.includes("dif_importe")?`<div class="note">dif. ${money(r.dif)}</div>`:"");
  else if(est)html=v?`<span class="chip ${RC_OK[k].includes(v)?"ok":"bad"}">${escH(v)}</span>`:'<span class="note">—</span>';
  else if(k==="resultado"){const [cl,tx]=RC_RES[v];html=`<span class="chip ${cl}">${tx}</span>${r.flags.filter(f=>f!==v).map(f=>`<div class="note">${escH(RC_FLAG[f])}</div>`).join("")}`}
  else if(k==="corr")html=r.origen==="txt"?`<span class="note">TXT línea ${r.lineas[0]}</span>`:`${escH(v||"")}<div class="note">fila ${r.fila}</div>`;
  else if(k==="proveedor")html=escH(v||"")||'<span class="note">—</span>';
  else html=v===""||v==null?'<span class="note">—</span>':escH(v);
  const cls=[k==="totalX"||k==="totalT"?"num":"",dif?"dif":"",k==="proveedor"?"wrap":"",["ruc","serie","numero","fechaX","fechaT","corr"].includes(k)?"mono":""].filter(Boolean).join(" ");
  return `<td${cls?` class="${cls}"`:""}>${html}</td>`;
}
function renderCompras(conError){
  if(!DB.user)return;
  q("#rcV5").hidden=DB.v5;
  const E=RC.excel,T=RC.txt,R=RC.res;
  /* encabezado: empresa y periodo */
  const e=rcEmpresa();
  const per=(E&&E.periodo)||(R&&R.periodo)||(T&&T.periodo)||"";
  q("#rcTitulo").innerHTML=e?`${punto(colorDe(e))} ${escH(e.nombre)}`:E&&E.razon?escH(E.razon):"Registro de Compras";
  const ruc=(E&&E.ruc)||(R&&R.ruc)||"";
  q("#rcSub").textContent=ruc||per?[ruc&&`RUC ${ruc}`,per&&`Periodo ${perLabel(per).toUpperCase()}`,E&&E.moneda&&`Expresado en ${E.moneda.toLowerCase()}`].filter(Boolean).join(" · "):"Cruza el Registro de Compras de CONCAR con el TXT del Validador de comprobantes de SUNAT";
  const re=q("#rcEmpresa");re.hidden=!(E&&ruc&&!e);if(!re.hidden)re.innerHTML=`<span class="chip warn">Empresa no registrada</span> <button class="linkbtn" data-go="empresas">Agregarla en Empresas</button>`;
  /* archivos */
  const fi=(box,nombre,x,detalle)=>{if(!x){if(!conError){q(box).hidden=true}return}q(box).hidden=false;q(box).className="rc-info";q(box).innerHTML=detalle;q(nombre).textContent=x.archivo};
  if(!E&&!conError)q("#rcExcelNombre").textContent="Registro de Compras de CONCAR (Formato 8.1, .xlsx)";
  if(!T&&!conError)q("#rcTxtNombre").textContent="Resultado de la consulta masiva de SUNAT, separado por «|»";
  fi("#rcExcelInfo","#rcExcelNombre",E,E&&`<b>${E.filas.length}</b> comprobante(s) · hoja «${escH(E.hoja)}» desde la fila ${E.primeraFila} · periodo ${E.periodo?perLabel(E.periodo).toLowerCase():"no indicado"} · cargado ${fechaHora(E.cargadoEn)}${E.problemas.length?`<div class="rc-warn">${E.problemas.length} fila(s) con datos incompletos: ${escH(E.problemas.slice(0,3).join(" · "))}${E.problemas.length>3?"…":""}</div>`:""}`);
  fi("#rcTxtInfo","#rcTxtNombre",T,T&&`<b>${T.lineas.length}</b> línea(s) leída(s) · fechas de ${perLabel(T.periodo).toLowerCase()} · cargado ${fechaHora(T.cargadoEn)}${T.errores.length?`<div class="rc-warn">${T.errores.length} línea(s) no se pudieron leer: ${escH(T.errores.slice(0,3).map(x=>`línea ${x.n}: ${x.msg}`).join(" · "))}${T.errores.length>3?"…":""}</div>`:""}${E&&E.periodo&&T.periodo!==E.periodo?`<div class="rc-warn">Las fechas del TXT son mayormente de ${perLabel(T.periodo).toLowerCase()} y el registro es de ${perLabel(E.periodo).toLowerCase()}: revisa que sean de la misma empresa y periodo.</div>`:""}`);
  const listo=!!(E&&T);
  q("#rcValidar").disabled=!listo;
  q("#rcEstadoCarga").textContent=R?(R.desdeHistorial?"Validación guardada (solo lectura). Carga los archivos para validar de nuevo."
      :`Validado ${fechaHora(R.validadoEn)} con tolerancia S/ ${R.tol.toFixed(2)}${RC.guardado?" · guardado en el historial":DB.v5?"":" · solo en esta pestaña (falta la actualización v5)"}`)
    :listo?"Listo: pulsa «Validar comprobantes».":!E&&!T?"Carga los dos archivos para habilitar la validación.":!E?"Falta el Registro de Compras (Excel).":"Falta el TXT del validador.";
  q("#rcVacio").hidden=!!R;q("#rcTrabajo").hidden=!R;
  renderRcHistorial();
  if(!R)return;
  const s=R.resumen;
  const kpi=(t,v,sub,cl,f)=>`<button type="button" class="kpi-btn${q("#rcFRes").value===f&&f?" activo":""}" ${f!=null?`data-rcf="${f}"`:"disabled"}><div class="eyebrow">${t}</div><div class="v"${cl?` style="color:var(--${cl})"`:""}>${v}</div><div class="s">${sub}</div></button>`;
  q("#rcKpis").innerHTML=(R.desdeHistorial?`<div class="rc-hist-aviso">Viendo la validación guardada el ${fechaHora(R.validadoEn)} por ${escH(R.usuario)} · ${escH(R.archivos)} <button class="linkbtn" id="rcCerrarHist">Cerrar</button></div>`:"")
    +`<div class="kgrp"><div class="eyebrow">Cargados</div><div class="kgrp-row">${kpi("Registro (Excel)",s.excel,"comprobantes importados",null,"")}${kpi("Validador (TXT)",s.txt,"líneas leídas",null,null)}</div></div>`
    +`<div class="kgrp kgrp-ok"><div class="eyebrow">Resultado</div><div class="kgrp-row">${kpi("Coinciden",`${s.coincide} <small>${s.pct}%</small>`,"RUC, tipo, serie, número, fecha e importe","ok","coincide")}</div></div>`
    +`<div class="kgrp kgrp-rev"><div class="eyebrow">Por revisar · ${problemasCompras(s)}</div><div class="kgrp-row kgrp-6">${kpi("Dif. de importe",s.dif_importe,"importe distinto",s.dif_importe?"bad":"","dif_importe")}
      ${kpi("Dif. de fecha",s.dif_fecha,"fecha distinta",s.dif_fecha?"bad":"","dif_fecha")}
      ${kpi("No están en TXT",s.no_txt,"en el Excel, no en el TXT",s.no_txt?"warn":"","no_txt")}
      ${kpi("Solo en TXT",s.solo_txt,"no figuran en el registro",s.solo_txt?"warn":"","solo_txt")}
      ${kpi("Duplicados",s.duplicado,"clave repetida",s.duplicado?"warn":"","duplicado")}
      ${kpi("Observados",s.observado,"no ACEPTADO, ACTIVO o HABIDO",s.observado?"bad":"","observado")}</div></div>`;
  renderRcAlertas();
  /* opciones de filtros */
  const tipos=[...new Set(R.filas.map(r=>rcTipo(r.tipo)).filter(Boolean))].sort();
  const ft=q("#rcFTipo"),vt=ft.value;ft.innerHTML=`<option value="">Todos</option>`+tipos.map(t=>`<option value="${escH(t)}">${escH(t)}${TIPO_CP[t]?" · "+escH(TIPO_CP[t]):""}</option>`).join("");ft.value=tipos.includes(vt)?vt:"";
  const fr=q("#rcFRes"),vr=fr.value;fr.innerHTML=`<option value="">Todos</option>`+Object.entries(RC_RES).map(([k,[,t]])=>`<option value="${k}">${t}</option>`).join("");fr.value=vr;
  const provs=new Map();for(const r of R.filas)if(r.ruc)provs.set(r.ruc,r.proveedor||provs.get(r.ruc)||"");
  q("#rcProveedores").innerHTML=[...provs].map(([r,n])=>`<option value="${escH(r)}">${escH(n)}</option>`).join("");
  renderRcTabla();
}
function renderRcTabla(){
  const R=RC.res;if(!R)return;
  const filas=rcOrdenar(rcFiltrar());RC.vista=filas;
  q("#rcCabecera").innerHTML=RC_COLS.map(([k,t,n])=>`<th${n?' class="num"':""} aria-sort="${RC.orden.col===k?(RC.orden.dir>0?"ascending":"descending"):"none"}"><button type="button" class="th-sort" data-rcsort="${k}">${t}<span aria-hidden="true">${RC.orden.col===k?(RC.orden.dir>0?" ▲":" ▼"):""}</span></button></th>`).join("");
  q("#rcConteo").textContent=`${filas.length} de ${R.filas.length} fila(s)${filas.length!==R.filas.length?" con los filtros elegidos":""}.`;
  q("#rcFilas").innerHTML=filas.length?filas.map(r=>`<tr class="rc-fila rc-${r.resultado}" tabindex="0" data-rcdet="${R.filas.indexOf(r)}">${RC_COLS.map(([k])=>rcCelda(r,k)).join("")}</tr>`).join(""):`<tr class="empty-row"><td colspan="${RC_COLS.length}">Ningún comprobante coincide con los filtros.</td></tr>`;
}
const RC_ALERTA={
  dif_importe:["bad","El importe del registro no coincide con el del validador","Puede ser un error de digitación, un tipo de cambio distinto o una nota de crédito o débito registrada por otro monto.","Compara con el comprobante (XML o PDF) y corrige el registro si corresponde."],
  dif_fecha:["bad","La fecha de emisión no coincide","El comprobante existe, pero con otra fecha de emisión en SUNAT.","Corrige la fecha en el registro; si la consulta se hizo con otra fecha, vuelve a generarla."],
  observado:["bad","Estado o condición observada","SUNAT informa un estado distinto de ACEPTADO o AUTORIZADO, o un contribuyente que no está ACTIVO o HABIDO.","Revisa cada caso con el área contable antes de usarlo como sustento del gasto o del crédito fiscal."],
  no_txt:["warn","No están en el TXT del validador","El TXT no tiene una línea con el mismo RUC, tipo, serie y número. Puede que no se incluyeran en la consulta masiva o que la serie o el número difieran. No significa que el comprobante sea inválido.","Revisa si se enviaron en la consulta; puedes generar el TXT de consulta en Validación SUNAT."],
  solo_txt:["warn","Están en el TXT, pero no en el registro","SUNAT validó comprobantes que no figuran en este Registro de Compras.","Revisa si falta registrarlos en CONCAR o si son de otro periodo o empresa."],
  duplicado:["warn","Claves repetidas","El mismo RUC, tipo, serie y número aparece más de una vez en el Excel o en el TXT. No se eliminó ni se fusionó ninguna fila.","Revisa si es un registro doble y corrígelo en el origen."],
  incompleto:["warn","Filas con datos incompletos","Faltan el RUC de 11 dígitos del proveedor, la serie o el número, y no se puede formar la clave de comparación.","Completa esos datos en el registro y vuelve a cargarlo."]
};
function renderRcAlertas(){
  const R=RC.res,box=q("#rcAlertas"),s=R.resumen;
  const items=Object.entries(RC_ALERTA).map(([k,a])=>[k,a,s[k]]).filter(x=>x[2]);
  const estados={};for(const r of R.filas)if(r.flags.includes("observado"))for(const [k,v] of [["estado",r.estado],["condicion",r.condicion],["domicilio",r.domicilio]])if(v&&!RC_OK[k].includes(v))estados[v]=(estados[v]||0)+1;
  const extra=[];
  if(RC.txt&&RC.txt.errores.length)extra.push(`<article class="alerta alerta-warn"><div class="alerta-head"><span class="chip warn">${RC.txt.errores.length}</span><b>Líneas del TXT que no se pudieron leer</b></div><p>${RC.txt.errores.slice(0,6).map(x=>`Línea ${x.n}: ${escH(x.msg)}`).join(" · ")}${RC.txt.errores.length>6?"…":""}</p><p class="note"><b>Qué hacer:</b> revisa esas líneas en el TXT; no se usaron en la comparación.</p></article>`);
  box.hidden=!items.length&&!extra.length;
  box.innerHTML=box.hidden?"":`<div class="alertas-head"><div><h2>Alertas de la validación</h2><p class="note" style="margin:2px 0 0">Qué revisar y por qué. Pulsa «Ver comprobantes» para filtrar la tabla.</p></div></div>
    <div class="alertas-lista">${items.map(([k,[nv,t,p,a],n])=>`<article class="alerta alerta-${nv}"><div class="alerta-head"><span class="chip ${nv}">${n}</span><b>${escH(t)}</b><button type="button" class="linkbtn" data-rcf="${k}">Ver comprobantes</button></div>
      <p>${escH(p)}${k==="observado"&&Object.keys(estados).length?` Valores recibidos: ${Object.entries(estados).map(([v,c])=>`<b>${escH(v)}</b> (${c})`).join(", ")}.`:""}</p><p class="note"><b>Qué hacer:</b> ${escH(a)}</p></article>`).join("")}${extra.join("")}</div>`;
}
function rcDetalle(i){
  const r=RC.res.filas[i];if(!r)return;
  const f=r.origen==="excel"&&RC.excel&&!RC.res.desdeHistorial?RC.excel.filas.find(x=>x.fila===r.fila):null;
  const x=r.lineas.map(n=>RC.txt&&!RC.res.desdeHistorial?RC.txt.lineas.find(z=>z.linea===n):null).filter(Boolean);
  q("#dlgRcEyebrow").textContent=r.origen==="txt"?`Solo en el TXT · línea ${r.lineas[0]}`:`Registro de Compras · fila ${r.fila}${r.corr?` · ${r.corr}`:""}`;
  q("#dlgRcTitulo").textContent=`${rcTipo(r.tipo)} ${r.serie}-${r.numero}`;
  const cmp=(t,a,b,ok)=>`<tr><th>${t}</th><td class="mono">${a===""||a==null?"—":escH(a)}</td><td class="mono">${b===""||b==null?"—":escH(b)}</td><td>${ok==null?"":ok?'<span class="chip ok">Coincide</span>':'<span class="chip bad">Distinto</span>'}</td></tr>`;
  const hay=r.origen==="excel"&&r.lineas.length;
  const [cl,tx]=RC_RES[r.resultado];
  q("#dlgRcCuerpo").innerHTML=`<div><span class="chip ${cl}">${tx}</span> ${r.flags.map(fl=>`<span class="chip muted">${escH(RC_FLAG[fl])}</span>`).join(" ")}${r.nota?` <span class="note">${escH(r.nota)}</span>`:""}</div>
    <div class="scroll"><table class="rc-cmp"><thead><tr><th>Dato</th><th>Registro (Excel)</th><th>Validador (TXT)</th><th></th></tr></thead><tbody>
      ${cmp("RUC proveedor",r.origen==="txt"?"":r.ruc,hay||r.origen==="txt"?r.ruc:"",hay?true:null)}
      ${cmp("Proveedor",r.proveedor,"",null)}
      ${cmp("Tipo",r.origen==="txt"?"":r.tipo,hay||r.origen==="txt"?(x[0]?x[0].tipo:r.tipo):"",hay?true:null)}
      ${cmp("Serie",r.origen==="txt"?"":r.serie,hay||r.origen==="txt"?(x[0]?x[0].serie:r.serie):"",hay?true:null)}
      ${cmp("Número",r.origen==="txt"?"":r.numero,hay||r.origen==="txt"?(x[0]?x[0].numero:r.numero):"",hay?true:null)}
      ${cmp("Fecha de emisión",f?f.fechaOrig||r.fechaX:r.fechaX,x[0]?x[0].fecha:r.fechaT,hay?!r.flags.includes("dif_fecha"):null)}
      ${cmp("Importe total",r.totalX==null?"":(f&&f.totalOrig)||money(r.totalX),r.totalT==null?"":(x[0]?x[0].importeOrig:money(r.totalT)),hay?!r.flags.includes("dif_importe"):null)}
      ${hay&&r.dif?`<tr><th>Diferencia</th><td colspan="3" class="mono">${money(r.dif)} (tolerancia S/ ${RC.res.tol.toFixed(2)})${r.flags.includes("moneda")?` · comparado como ${money(Math.abs(r.totalX))} ÷ T.C. ${r.tc}`:""}</td></tr>`:""}
      ${cmp("Estado del comprobante","",r.estado,r.estado?RC_OK.estado.includes(r.estado):null)}
      ${cmp("Condición del contribuyente","",r.condicion,r.condicion?RC_OK.condicion.includes(r.condicion):null)}
      ${cmp("Condición de domicilio","",r.domicilio,r.domicilio?RC_OK.domicilio.includes(r.domicilio):null)}
    </tbody></table></div>
    ${x.length?`<div><div class="eyebrow">Línea${x.length>1?"s":""} del TXT</div>${x.map(z=>`<div class="mono rc-linea">${z.linea}: ${escH([z.ruc,z.tipo,z.serie,z.numero,z.fecha,z.importeOrig,z.estado,z.condicion,z.domicilio,...z.extra].join("|"))}|</div>`).join("")}</div>`:""}
    ${f?`<details><summary>Todas las columnas del registro (fila ${f.fila})</summary><div class="scroll"><table class="rc-campos"><tbody>${f.campos.map(([k,v])=>`<tr><th>${escH(k)}</th><td class="mono">${v?escH(v):'<span class="note">vacío</span>'}</td></tr>`).join("")}</tbody></table></div></details>`:RC.res.desdeHistorial?`<p class="note">Validación guardada: el detalle de todas las columnas solo está disponible con los archivos cargados.</p>`:""}`;
  q("#dlgRc").showModal();
}
/* ---- Exportación a Excel ---- */
async function rcExportar(soloFiltrados){
  const R=RC.res;if(!R)return;
  const filas=soloFiltrados?(RC.vista||rcFiltrar()):rcOrdenar(R.filas);
  if(!filas.length){aviso("No hay filas para exportar con estos filtros");return}
  const e=rcEmpresa(),razon=(e&&e.nombre)||(RC.excel&&RC.excel.razon)||R.razon||"EMPRESA",per=(RC.excel&&RC.excel.periodo)||R.periodo||(RC.txt&&RC.txt.periodo)||"";
  const titulo=`${razon.toUpperCase()} - VALIDACION DEL REGISTRO DE COMPRAS - ${perLabel(per).toUpperCase()}`;
  const filtro=soloFiltrados?rcDescFiltros():"";
  const cols=[{h:"Correlativo",w:14},{h:"RUC",w:14,tipo:"entero"},{h:"Proveedor",w:34,al:"left",wrap:true},{h:"Tipo",w:7},{h:"Serie",w:8},{h:"Número",w:12},{h:"Fecha Excel",w:12,tipo:"fecha"},{h:"Fecha TXT",w:12,tipo:"fecha"},
    {h:"Total Excel",w:13,tipo:"importe"},{h:"Total TXT",w:13,tipo:"importe"},{h:"Diferencia",w:11,tipo:"importe"},{h:"Estado",w:13},{h:"Condición contribuyente",w:14},{h:"Condición domicilio",w:13},{h:"Resultado",w:20},{h:"Observaciones",w:40,al:"left",wrap:true}];
  const fila=r=>[r.origen==="txt"?`TXT línea ${r.lineas[0]}`:(r.corr||`fila ${r.fila}`),r.ruc,r.proveedor,r.tipo,r.serie,r.numero,r.fechaX,r.fechaT,r.totalX,r.totalT,r.dif||(r.dif===0?0:""),r.estado,r.condicion,r.domicilio,RC_RES[r.resultado][1],
    [...r.flags.map(f=>RC_FLAG[f]),r.nota].filter(Boolean).join(" · ")];
  const color=lista=>(k,i)=>{const r=lista[k];if(i===14)return r.resultado==="coincide"?XL.verde:RC_RES[r.resultado][0]==="bad"?XL.rojo:XL.ambar;
    if((i===6||i===7)&&r.flags.includes("dif_fecha"))return XL.rojo;if((i>=8&&i<=10)&&r.flags.includes("dif_importe"))return XL.rojo;
    if(i>=11&&i<=13){const v=[r.estado,r.condicion,r.domicilio][i-11];const k2=["estado","condicion","domicilio"][i-11];if(v&&!RC_OK[k2].includes(v))return XL.rojo}return null};
  const s=soloFiltrados?resumenCruce(filas,filas.filter(r=>r.origen==="excel").length,filas.filter(r=>r.totalT!=null).length):R.resumen;
  const resumen=[["Empresa",razon],["RUC",(RC.excel&&RC.excel.ruc)||R.ruc||""],["Periodo",perLabel(per).toUpperCase()],["Registro de Compras (Excel)",`${(RC.excel&&RC.excel.archivo)||R.archivoExcel||""}${RC.excel?` · cargado ${fechaHora(RC.excel.cargadoEn)}`:""}`],
    ["Validador (TXT)",`${(RC.txt&&RC.txt.archivo)||R.archivoTxt||""}${RC.txt?` · cargado ${fechaHora(RC.txt.cargadoEn)}`:""}`],["Validado",`${fechaHora(R.validadoEn)} por ${R.usuario||""}`],["Tolerancia de importe",`S/ ${R.tol.toFixed(2)}`],
    ...(soloFiltrados?[["Filtro aplicado",filtro]]:[]),
    ["Comprobantes del registro (Excel)",s.excel],["Líneas del validador (TXT)",s.txt],["Coinciden / validados",`${s.coincide} (${s.pct}%)`],["Diferencia de importe",s.dif_importe],["Diferencia de fecha",s.dif_fecha],
    ["No encontrados en TXT",s.no_txt],["Solo en TXT",s.solo_txt],["Duplicados",s.duplicado],["Estado observado",s.observado],["Datos incompletos",s.incompleto]];
  const difs=filas.filter(r=>r.resultado!=="coincide");
  const base=`VALIDACION_COMPRAS_${nombreArchivo(razon)}_${per}${soloFiltrados?"_FILTRADO":""}.xlsx`;
  await exportarFormato(base,[
    {nombre:"Resumen",titulo,subtitulo:soloFiltrados?`Solo filas filtradas: ${filtro}`:"",cols:[{h:"Concepto",w:36,al:"left",negrita:true},{h:"Valor",w:70,al:"left",wrap:true}],filas:resumen.map(([a,b])=>[a,String(b)])},
    {nombre:"Detalle",titulo,subtitulo:filtro?`Filtro: ${filtro}`:"",cols,filas:filas.map(fila),color:color(filas)},
    {nombre:"Diferencias",titulo:`${titulo} - DIFERENCIAS`,cols,filas:difs.map(fila),color:color(difs)}
  ]);
}
function rcDescFiltros(){
  const p=[];const fr=q("#rcFRes").value;if(fr)p.push(`resultado ${RC_RES[fr][1]}`);if(q("#rcFProv").value.trim())p.push(`proveedor «${q("#rcFProv").value.trim()}»`);
  if(q("#rcFTipo").value)p.push(`tipo ${q("#rcFTipo").value}`);if(q("#rcFDesde").value)p.push(`desde ${q("#rcFDesde").value.split("-").reverse().join("/")}`);
  if(q("#rcFHasta").value)p.push(`hasta ${q("#rcFHasta").value.split("-").reverse().join("/")}`);if(q("#rcFBuscar").value.trim())p.push(`serie/número «${q("#rcFBuscar").value.trim()}»`);
  return p.join(" · ")||"sin filtros";
}
/* ---- Historial ---- */
function renderRcHistorial(){
  const tb=q("#rcHistFilas");if(!tb)return;
  if(!DB.v5){q("#rcHistNota").textContent="El historial se activa al ejecutar supabase_actualizacion_v5.sql en Supabase.";tb.innerHTML=`<tr class="empty-row"><td colspan="8">Sin historial: falta la actualización v5 de la base de datos.</td></tr>`;return}
  const ruc=(RC.excel&&RC.excel.ruc)||(RC.res&&RC.res.ruc)||"";
  const todas=q("#rcHistTodas").checked||!ruc;
  const lista=RC.historial.filter(h=>todas||h.ruc_empresa===ruc);
  q("#rcHistNota").textContent=`Cada validación se guarda con la empresa, el periodo, los archivos, la fecha y el usuario.${todas?"":" Mostrando solo esta empresa."}`;
  tb.innerHTML=lista.length?lista.slice(0,60).map(h=>{const e=DB.empresas.find(x=>x.ruc===h.ruc_empresa);const s=h.resumen||{};return `<tr${RC.res&&RC.res.histId===h.id?' class="sel"':""}>
    <td class="note">${fechaHora(h.creado_en)}</td><td>${e?punto(colorDe(e))+" "+escH(e.nombre):escH(h.razon_social||h.ruc_empresa)}</td><td>${perLabel(h.periodo)}</td>
    <td class="wrap note" style="max-width:260px">${escH(h.archivo_excel)}<br>${escH(h.archivo_txt)}</td><td class="num">${s.excel??"—"}</td><td class="num">${s.coincide??"—"}${s.pct!=null?` <span class="note">(${s.pct}%)</span>`:""}</td>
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
  RC.res={filas:(data.resultados||[]).map(r=>({flags:[],lineas:[],...r})),tol:+h.tolerancia,validadoEn:h.creado_en,usuario:h.usuario_email,resumen:h.resumen,desdeHistorial:true,histId:id,
    ruc:h.ruc_empresa,razon:h.razon_social,periodo:h.periodo,archivoExcel:h.archivo_excel,archivoTxt:h.archivo_txt,archivos:`${h.archivo_excel} · ${h.archivo_txt}`};
  RC.guardado=id;["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");
  renderCompras();q("#rcTrabajo").scrollIntoView({behavior:"smooth",block:"start"});
}
async function rcEliminarHistorial(id){
  if(!await confirmar("Eliminar validación","Se eliminará del historial esta validación del Registro de Compras. Los archivos originales no se tocan.","Eliminar"))return;
  const {error}=await sb.from("validaciones_compras").delete().eq("id",id);
  if(error){aviso("No se pudo eliminar: "+mensajeError(error));return}
  RC.historial=RC.historial.filter(x=>x.id!==id);if(RC.res&&RC.res.histId===id){RC.res=null}renderCompras();aviso("Validación eliminada del historial");
}
function rcLimpiar(){
  RC.excel=null;RC.txt=null;RC.res=null;RC.guardado=null;q("#rcExcel").value="";q("#rcTxt").value="";
  ["#rcExcelInfo","#rcTxtInfo"].forEach(s=>q(s).hidden=true);
  ["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");renderCompras();
}
function enlazarCompras(){
  q("#rcExcel").addEventListener("change",e=>{const f=e.target.files[0];if(f)rcCargarExcel(f);e.target.value=""});
  q("#rcTxt").addEventListener("change",e=>{const f=e.target.files[0];if(f)rcCargarTxt(f);e.target.value=""});
  for(const [id,fn] of [["#rcDropExcel",rcCargarExcel],["#rcDropTxt",rcCargarTxt]]){
    const d=q(id);d.addEventListener("dragover",e=>{e.preventDefault();d.classList.add("over")});d.addEventListener("dragleave",()=>d.classList.remove("over"));
    d.addEventListener("drop",e=>{e.preventDefault();d.classList.remove("over");const f=e.dataTransfer.files[0];if(f)fn(f)});
  }
  q("#rcValidar").addEventListener("click",rcValidar);
  q("#rcLimpiar").addEventListener("click",rcLimpiar);
  q("#rcTol").addEventListener("change",()=>{const t=q("#rcTol");if(!(+t.value>=0))t.value="0.01";if(+t.value>1)t.value="1";if(RC.res&&!RC.res.desdeHistorial)rcValidar()});
  ["#rcFRes","#rcFTipo","#rcFDesde","#rcFHasta"].forEach(s=>q(s).addEventListener("change",()=>{renderCompras()}));
  ["#rcFProv","#rcFBuscar"].forEach(s=>q(s).addEventListener("input",renderRcTabla));
  q("#rcFLimpiar").addEventListener("click",()=>{["#rcFRes","#rcFProv","#rcFTipo","#rcFDesde","#rcFHasta","#rcFBuscar"].forEach(s=>q(s).value="");renderCompras()});
  q("#rcXlsTodo").addEventListener("click",()=>rcExportar(false));
  q("#rcXlsFiltro").addEventListener("click",()=>rcExportar(true));
  q("#rcHistTodas").addEventListener("change",renderRcHistorial);
  q("#sec-compras").addEventListener("click",e=>{
    const s=e.target.closest("[data-rcsort]");if(s){const k=s.dataset.rcsort;RC.orden=RC.orden.col===k?{col:k,dir:-RC.orden.dir}:{col:k,dir:1};renderRcTabla();return}
    const f=e.target.closest("[data-rcf]");if(f){q("#rcFRes").value=q("#rcFRes").value===f.dataset.rcf?"":f.dataset.rcf;renderCompras();q("#rcFilas").closest("section").scrollIntoView({behavior:"smooth",block:"start"});return}
    const h=e.target.closest("[data-rchist]");if(h){rcAbrirHistorial(+h.dataset.rchist);return}
    const hd=e.target.closest("[data-rchistdel]");if(hd){rcEliminarHistorial(+hd.dataset.rchistdel);return}
    if(e.target.closest("#rcCerrarHist")){RC.res=null;renderCompras();return}
    const tr=e.target.closest("[data-rcdet]");if(tr)rcDetalle(+tr.dataset.rcdet);
  });
  q("#rcFilas").addEventListener("keydown",e=>{const tr=e.target.closest("[data-rcdet]");if(tr&&(e.key==="Enter"||e.key===" ")){e.preventDefault();rcDetalle(+tr.dataset.rcdet)}});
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
  DB.sugerencias.push(data);f.reset();q("#sugCuenta").textContent="0 / 2000";aviso("¡Gracias! Tu mensaje quedó registrado.");renderSugerencias();renderPanel();
}
let sugEditando=null,sugModo="editar";
function abrirSug(id,modo){
  const s=DB.sugerencias.find(x=>x.id===id);if(!s)return;sugEditando=s;sugModo=modo;
  const f=q("#formSug");limpiarErrores(f);
  q("#dlgSugTitulo").textContent=modo==="responder"?"Responder":"Editar sugerencia";
  q("#fsEditar").hidden=modo!=="editar";q("#fsResponder").hidden=modo!=="responder";
  q("#fsTipo").value=s.tipo;q("#fsSeccion").value=s.seccion;q("#fsPrioridad").value=s.prioridad;q("#fsTitulo").value=s.titulo;q("#fsMensaje").value=s.mensaje;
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
}
async function estadoSug(id,estado){
  const s=DB.sugerencias.find(x=>x.id===id);if(!s||s.estado===estado)return;
  const {data,error}=await sb.from("sugerencias").update({estado}).eq("id",id).select().single();
  if(error){aviso(mensajeError(error));renderSugerencias();return}
  DB.sugerencias[DB.sugerencias.indexOf(s)]=data;aviso(`Estado: ${SUG_EST[estado][1]}`);renderSugerencias();renderPanel();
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
function lineasTxt(libros,soloPendientes){
  const out=[],excl=[],vistos=new Set(),sep=sepTxt();
  for(const libro of libros)for(const f of VAL.libros[libro]){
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
  for(const libro of libros)for(const f of VAL.libros[libro]){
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
  q("#txtResultadoNota").textContent=r.conResultado?`${r.conResultado} comprobante(s) con resultado de SUNAT. Pégalo en Excel y usa «Datos → Texto en columnas» con el separador elegido.`:"Aún no hay resultados de la validación: usa las pestañas Ventas o Compras y pulsa «Validar con SUNAT», o carga el TXT en SOL.";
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
const NOTAS={ruc:"",periodo:""};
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
  if(VAL.ruc===ruc&&VAL.periodo===periodo){
    for(const libro of ["ventas","compras"]){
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
  q("#notasTitulo").innerHTML=e?`${punto(colorDe(e))} ${escH(e.nombre)} · ${escH(perLabel(NOTAS.periodo))}`:"Comentarios y recomendaciones";
  /* recomendaciones automáticas */
  const recs=NOTAS.ruc?recomendaciones(NOTAS.ruc,NOTAS.periodo):[];
  const cargado=(VAL.ruc===NOTAS.ruc&&VAL.periodo===NOTAS.periodo)||(()=>{const o=ENGINE&&ENGINE.observaciones();return o&&o.ruc===NOTAS.ruc&&o.periodo===NOTAS.periodo})();
  NOTAS.recs=recs;
  q("#recLista").innerHTML=!NOTAS.ruc?`<p class="note">Elige una empresa y un periodo.</p>`:!cargado&&!recs.length?`<p class="note">Carga la liquidación de este periodo en «Exportar PLAME» o «Validación SUNAT» para ver recomendaciones automáticas.</p>`:recs.map((r,i)=>`<div class="rec rec-${r.nivel}">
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
  const i=DB.notas.findIndex(x=>x.id===res.data.id);if(i>=0)DB.notas[i]=res.data;else DB.notas.push(res.data);
  aviso(notaEditando?"Comentario actualizado":"Comentario guardado");notaEditando=null;f.reset();q("#notaGuardar").textContent="Guardar";renderNotas();renderPanel();
}
async function guardarRecomendacion(i){
  const r=(NOTAS.recs||[])[i];if(!r||!NOTAS.ruc)return;
  const texto=`${r.titulo}: ${r.texto}${r.detalle.length?"\n• "+r.detalle.slice(0,15).join("\n• "):""}`.slice(0,2000);
  const {data,error}=await sb.from("notas_periodo").insert({ruc_empresa:NOTAS.ruc,periodo:NOTAS.periodo,tipo:"recomendacion",texto,autor_id:DB.user.id,autor_email:DB.user.email}).select().single();
  if(error){aviso(mensajeError(error));return}
  DB.notas.push(data);aviso("Recomendación guardada para el periodo");renderNotas();renderPanel();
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
  bar.hidden=["config","sugerencias","consulta"].includes(CTX.sec);
  const se=q("#ctxEmpresa");const lista=DB.empresas.filter(e=>e.activa||e.ruc===CTX.ruc).slice().sort((a,b)=>a.nombre.localeCompare(b.nombre));
  se.innerHTML=(CTX.ruc?"":`<option value="">Elige la empresa</option>`)+lista.map(e=>`<option value="${e.ruc}">${escH(e.nombre)}</option>`).join("");se.value=CTX.ruc;
  const e=DB.empresas.find(x=>x.ruc===CTX.ruc);bar.style.setProperty("--c",e?colorDe(e):"var(--accent)");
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
  if(urg.length)al.innerHTML=`<b>${urg.length} empresa(s) con vencimiento en 3 días o menos (${escH(perLabel(per))}):</b> ${urg.map(f=>`${escH(f.e.nombre)} (${escH(semaforo(f.ven,false)[1].toLowerCase())})`).join(", ")}.`;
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
    return `<div class="ref-grupo"><div class="ref-grupo-h"><b>Termina en ${escH(t)}</b><span class="note">${prox?`próximo: ${escH(fechaCorta(prox.fecha))}`:""}</span></div>${es.length?es.map(e=>`<span class="chip muted emp-chip">${punto(colorDe(e))}${escH(e.nombre)}</span>`).join(""):'<span class="note">Sin empresas</span>'}</div>`}).join("");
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
      <tr><th>${VAL.tab==="ventas"?"Cliente":"Proveedor"}</th><td>${escH(f.nombre||"—")}<div class="note mono">${escH(f.doc||"")}</div></td></tr>
      <tr><th>RUC emisor</th><td class="mono">${escH(p.emisor||"—")}</td></tr>
      <tr><th>Importe</th><td class="mono">${money(f.total)}${p.convertido?` <span class="note">T.C. ${escH(f.tc)}</span>`:""}</td></tr>
      ${est("estado_cp",r.estadoCp,CP_TXT,"Estado del comprobante")}${est("estado_ruc",r.estadoRuc,RUC_TXT,"Estado del contribuyente")}${est("cond_domicilio",r.condDomiRuc,DOM_TXT,"Condición del domicilio")}
    </tbody></table>
    ${diags.map(k=>{const D=DIAG_INFO[k];return `<article class="alerta alerta-${D.nivel}"><div class="alerta-head"><b>${escH(D.titulo)}</b></div><p>${escH(D.porque)}</p><p class="note"><b>Qué hacer:</b> ${escH(D.accion)}</p></article>`}).join("")}
    ${r.detalle&&r.resultado!=="valido"?`<p class="note"><b>Detalle:</b> ${escH(r.detalle)}</p>`:""}
    ${(r.observaciones||[]).length?`<p class="note"><b>Observaciones de SUNAT:</b> ${escH(r.observaciones.join(" · "))}</p>`:""}`;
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
    descargar(new Blob([JSON.stringify({generado:new Date().toISOString(),version:APP_VERSION,empresas:emp,configuracion_empresa:cfg,ajustes_periodo:aj,exportaciones:exp,codigos_plame:cod,validaciones_cpe:val,sugerencias:sug,notas_periodo:notas,validaciones_compras:vcomp,sunat_parametros:spar,sunat_cronograma:scro,sunat_codigos:scod,flujo_mensual:flu},null,2)],{type:"application/json"}),`copia_inorder_plame_${new Date().toISOString().slice(0,10)}.json`);
    aviso("Copia de seguridad descargada");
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

/* ---------- 10. Sesión, navegación e inicio ---------- */
function irA(sec){
  if(!q("#sec-"+sec))sec="panel";
  qa(".main>.section").forEach(s=>s.hidden=s.id!=="sec-"+sec);
  qa(".nav button").forEach(b=>{if(b.dataset.sec===sec)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")});
  q("#sidebar").classList.remove("open");q("#menuToggle").setAttribute("aria-expanded","false");
  if(location.hash!=="#"+sec)history.replaceState(null,"","#"+sec);
  if(sec==="notas")renderNotas();if(sec==="sunat")renderSunat();if(sec==="compras")renderCompras();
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
    DB.exportaciones=exp;
    const saved={ruc:prefs().ruc,settingsBy:{},over:{},rh:{}};
    for(const c of cfg){saved.settingsBy[c.ruc]=c.ajustes;snap.cfg[c.ruc]=JSON.stringify(c.ajustes)}
    for(const a of aj){const k=`${a.ruc}-${a.periodo}`;if(a.correcciones!=null)saved.over[k]=a.correcciones;if(a.recibos!=null)saved.rh[k]=a.recibos;snap.per[k]=JSON.stringify({o:a.correcciones??null,r:a.recibos??null})}
    if(!ENGINE)ENGINE=startEngine({empresas:DB.empresas,codigos:DB.codigos,saved,onSave:S=>{setPref("ruc",S.ruc);programarGuardado(S)},onNewEmpresa:altaDesdeExcel,onExport:registrarExportacion,onEmpresa:alCambiarEmpresa,onWorkbook:(wb,f,emp,per)=>{const n=cargarLibroValidacion(wb,f,emp,per);if(emp&&per){const pr=`${per.y}${p2(per.m)}`;ctxDesde({ruc:emp.ruc,periodo:pr},"archivo");marcarPaso(emp.ruc,pr,1,"listo",`Liquidación ${f}`)}return n}});
  }catch(err){
    DB.user=null;await sb.auth.signOut().catch(()=>{});
    mostrarLogin("Ingresaste, pero no se pudo leer la base de datos: "+mensajeError(err));return;
  }
  q("#userEmail").textContent=DB.user.email;q("#cfgEmail").textContent=DB.user.email;
  q("#cfgUltimo").textContent=fechaHora(DB.user.last_sign_in_at);q("#cfgDb").textContent=new URL(SUPABASE_URL).host;
  q("#bannerV2").hidden=DB.v2;
  q("#boot").hidden=true;q("#app").hidden=false;
  renderPanel();renderEmpresas();renderFiltrosHistorial();renderHistorial();renderFiltrosCodigos();renderCodigos();renderSunat();renderSugerencias();renderNotas();renderCompras();
  ENGINE.empresasCambiaron();
  ctxIniciar();renderConsulta();renderParametros();renderVencimientos();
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
    const {data,error}=await sb.auth.signInWithPassword({email,password:pass});
    b.disabled=false;b.textContent="Ingresar";
    if(error){
      const m=error.message||"";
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
    const tl=e.target.closest("#sunatTabs button[data-libro]");if(tl){VAL.tab=tl.dataset.libro;renderSunat();return}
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
  enlazarV8();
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
