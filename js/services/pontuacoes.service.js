import { db, auth } from "../config/firebase.js";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

import {
  criarIdSeguro,
  normalizarUser
} from "../core/utils.js";

import {
  normalizarNomeSub
} from "../core/subs.js";

import {
  calcularPontuacoesPorMembro
} from "../core/exportacao-pontuacoes.js";

import {
  excluirMembro
} from "./membros.service.js";

const SUPERADMIN_UID = "TYd7SwJ3PeUdxZvdaNLnoxaTjDd2";

function usuarioAtualEhSuperadmin() {
  return auth.currentUser?.uid === SUPERADMIN_UID;
}

function obterMetadadosCriador() {
  const uidAtual = auth.currentUser?.uid || null;
  const ehSuperadmin = uidAtual === SUPERADMIN_UID;

  return {
    criadoPorUid: uidAtual,
    ocultoParaOutros: ehSuperadmin
  };
}

function usuarioAtualPodeRemoverRegistro(registro) {
  if (!registro?.ocultoParaOutros) {
    return true;
  }

  return usuarioAtualEhSuperadmin();
}

function ordenarPorCriadoEmDesc(lista) {
  return [...lista].sort((a, b) => {
    const dataA = a.criadoEm?.seconds || 0;
    const dataB = b.criadoEm?.seconds || 0;

    return dataB - dataA;
  });
}

function ordenarPorTotalDesc(lista) {
  return [...lista].sort((a, b) => {
    return Number(b.totalGeral || 0) - Number(a.totalGeral || 0);
  });
}

function calcularTotalGeral(totalAtual, pontosRecebidos) {
  const atual = Number(totalAtual || 0);
  const pontos = Number(pontosRecebidos || 0);

  return atual + pontos;
}

async function excluirCadastrosComSaldoZerado(users) {
  const membrosPorIdSeguro = new Map();

  for (const user of users) {
    const userNormalizado = normalizarUser(user);
    const userIdSeguro = criarIdSeguro(userNormalizado);

    if (userIdSeguro) {
      membrosPorIdSeguro.set(userIdSeguro, {
        id: userIdSeguro,
        user: userNormalizado
      });
    }
  }

  if (membrosPorIdSeguro.size === 0) {
    return;
  }

  const snapshot = await getDocs(collection(db, "pontuacaoGeral"));
  const registros = snapshot.docs.map((documento) => documento.data());
  const membros = Array.from(membrosPorIdSeguro.values());
  const pontuacoes = calcularPontuacoesPorMembro(registros, membros, {
    incluirSaldoZero: true
  });
  const saldosPorIdSeguro = new Map(
    pontuacoes.map(({ user, pontos }) => [criarIdSeguro(user), pontos])
  );

  for (const membro of membros) {
    const saldo = saldosPorIdSeguro.get(membro.id);

    if (saldo === 0) {
      await excluirMembro(membro.id);
    }
  }
}

async function prepararMembroNoBatch(batch, {
  nome,
  user,
  atualizarUser = false
}) {
  const userNormalizado = normalizarUser(user);
  const membroId = criarIdSeguro(userNormalizado);
  const membroRef = doc(db, "membros", membroId);
  const membroSnap = await getDoc(membroRef);

  if (!membroSnap.exists()) {
    batch.set(membroRef, {
      nome: atualizarUser
        ? userNormalizado.replace(/^@/, "").trim()
        : nome.trim(),
      user: userNormalizado,
      criadoEm: serverTimestamp(),
      atualizadoEm: serverTimestamp()
    });
  } else if (atualizarUser) {
    batch.update(membroRef, {
      user: userNormalizado,
      atualizadoEm: serverTimestamp()
    });
  }

  return userNormalizado;
}

async function buscarMembroExistente(user) {
  const userNormalizado = normalizarUser(user);
  const membroId = criarIdSeguro(userNormalizado);
  const membroRef = doc(db, "membros", membroId);
  const membroSnap = await getDoc(membroRef);

  if (!membroSnap.exists()) {
    return null;
  }

  return {
    id: membroId,
    ...membroSnap.data()
  };
}

async function somarPontuacaoGeralNoBatch(batch, {
  semana,
  nome,
  user,
  categoria,
  pontos,
  atualizarUser = false
}) {
  const userNormalizado = normalizarUser(user);
  const pontuacaoId = `${criarIdSeguro(semana)}_${criarIdSeguro(userNormalizado)}`;
  const pontuacaoRef = doc(db, "pontuacaoGeral", pontuacaoId);
  const pontuacaoSnap = await getDoc(pontuacaoRef);

  const campoCategoria = `total_${categoria}`;
  const pontosNumericos = Number(pontos || 0);

  if (!pontuacaoSnap.exists()) {
    const totalGeralAtualizado = calcularTotalGeral(0, pontosNumericos);

    batch.set(pontuacaoRef, {
      semana,
      nome,
      user: userNormalizado,
      [campoCategoria]: pontosNumericos,
      totalGeral: totalGeralAtualizado,
      atualizadoEm: serverTimestamp()
    });

    return;
  }

  const dadosAtuais = pontuacaoSnap.data();
  const totalAtual = Number(dadosAtuais.totalGeral || 0);
  const totalGeralAtualizado = calcularTotalGeral(totalAtual, pontosNumericos);

  const dadosAtualizados = {
    [campoCategoria]: increment(pontosNumericos),
    totalGeral: totalGeralAtualizado,
    atualizadoEm: serverTimestamp()
  };

  if (atualizarUser) {
    dadosAtualizados.user = userNormalizado;
  }

  batch.update(pontuacaoRef, dadosAtualizados);
}

function adicionarHistoricoNoBatch(batch, {
  semana,
  nome,
  user,
  categoria,
  pontos,
  origem = ""
}) {
  const historicoRef = doc(collection(db, "historicoPontuacoes"));
  const metadadosCriador = obterMetadadosCriador();

  batch.set(historicoRef, {
    semana,
    nome,
    user: normalizarUser(user),
    categoria,
    pontos: Number(pontos || 0),
    origem,
    criadoEm: serverTimestamp(),
    ...metadadosCriador
  });
}

export async function registrarPontuacaoSub({
  sub,
  semana,
  membros,
  fichaOriginal = ""
}) {
  const batch = writeBatch(db);
  const envioRef = doc(collection(db, "enviosSubs"));
  const metadadosCriador = obterMetadadosCriador();
  const subNormalizado = normalizarNomeSub(sub);

  batch.set(envioRef, {
    sub: subNormalizado,
    semana,
    totalMembros: membros.length,
    fichaOriginal,
    criadoEm: serverTimestamp(),
    ...metadadosCriador
  });
  for (const membro of membros) {
    const userNormalizado = await prepararMembroNoBatch(batch, {
      nome: membro.nome,
      user: membro.user
    });

    const pontos = Number(membro.pontos || 0);
    const pontuacaoRef = doc(collection(db, "pontuacoesSubs"));

    batch.set(pontuacaoRef, {
      envioId: envioRef.id,
      semana,
      sub: subNormalizado,
      nome: membro.nome,
      user: userNormalizado,
      pontos,
      criadoEm: serverTimestamp(),
      ...metadadosCriador
    });

    await somarPontuacaoGeralNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria: "subs",
      pontos
    });

    adicionarHistoricoNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria: "subs",
      pontos,
      origem: subNormalizado
    });
  }

  await batch.commit();
  await excluirCadastrosComSaldoZerado(membros.map((membro) => membro.user));

  return envioRef.id;
}

export async function registrarPontuacaoFixa({
  semana,
  membros,
  categoria,
  pontos,
  colecao,
  origem
}) {
  const batch = writeBatch(db);
  const envioRef = doc(collection(db, `envios_${colecao}`));
  const metadadosCriador = obterMetadadosCriador();

  batch.set(envioRef, {
    semana,
    categoria,
    origem,
    pontosPorMembro: Number(pontos || 0),
    totalMembros: membros.length,
    criadoEm: serverTimestamp(),
    ...metadadosCriador
  });

  for (const membro of membros) {
    const userNormalizado = await prepararMembroNoBatch(batch, {
      nome: membro.nome,
      user: membro.user
    });

    const pontosNumericos = Number(pontos || 0);
    const registroRef = doc(collection(db, colecao));

    batch.set(registroRef, {
      envioId: envioRef.id,
      semana,
      categoria,
      origem,
      nome: membro.nome,
      user: userNormalizado,
      pontos: pontosNumericos,
      criadoEm: serverTimestamp(),
      ...metadadosCriador
    });

    await somarPontuacaoGeralNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria,
      pontos: pontosNumericos
    });

    adicionarHistoricoNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria,
      pontos: pontosNumericos,
      origem
    });
  }

  await batch.commit();
  await excluirCadastrosComSaldoZerado(membros.map((membro) => membro.user));

  return envioRef.id;
}

export async function registrarPontuacaoVariavel({
  semana,
  membros,
  categoria,
  colecao,
  origem
}) {
  const batch = writeBatch(db);
  const envioRef = doc(collection(db, `envios_${colecao}`));
  const metadadosCriador = obterMetadadosCriador();

  batch.set(envioRef, {
    semana,
    categoria,
    origem,
    totalMembros: membros.length,
    criadoEm: serverTimestamp(),
    ...metadadosCriador
  });

  for (const membro of membros) {
    const userNormalizado = await prepararMembroNoBatch(batch, {
      nome: membro.nome,
      user: membro.user
    });

    const pontos = Number(membro.pontos || 0);
    const descricao = membro.descricao || "";
    const registroRef = doc(collection(db, colecao));

    batch.set(registroRef, {
      envioId: envioRef.id,
      semana,
      categoria,
      origem,
      nome: membro.nome,
      user: userNormalizado,
      pontos,
      descricao,
      criadoEm: serverTimestamp(),
      ...metadadosCriador
    });

    await somarPontuacaoGeralNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria,
      pontos
    });

    adicionarHistoricoNoBatch(batch, {
      semana,
      nome: membro.nome,
      user: userNormalizado,
      categoria,
      pontos,
      origem: descricao ? `${origem}: ${descricao}` : origem
    });
  }

  await batch.commit();
  await excluirCadastrosComSaldoZerado(membros.map((membro) => membro.user));

  return envioRef.id;
}

export async function registrarCompraLojaLunar({
  semana,
  nome,
  user,
  pontos,
  compra
}) {
  const compras = await registrarComprasLojaLunar({
    semana,
    compras: [{ nome, user, pontos, compra }]
  });

  return compras[0];
}

function juntarTextosCompra(textoAtual, novoTexto) {
  return [textoAtual, novoTexto]
    .map((texto) => String(texto || "").trim())
    .filter(Boolean)
    .join(" | ");
}

function consolidarComprasLojaLunar(compras) {
  const comprasPorUser = new Map();

  for (const compra of compras) {
    const user = normalizarUser(compra.user);
    const compraExistente = comprasPorUser.get(user);

    if (compraExistente) {
      compraExistente.pontos += Math.abs(Number(compra.pontos || 0));
      compraExistente.compra = juntarTextosCompra(compraExistente.compra, compra.compra);
      continue;
    }

    comprasPorUser.set(user, {
      ...compra,
      user,
      pontos: Math.abs(Number(compra.pontos || 0))
    });
  }

  return Array.from(comprasPorUser.values());
}

export async function registrarComprasLojaLunar({ semana, compras }) {
  if (!Array.isArray(compras) || !compras.length) {
    throw new Error("Informe ao menos uma compra para registrar.");
  }

  const comprasConsolidadas = consolidarComprasLojaLunar(compras);
  const membros = await Promise.all(
    comprasConsolidadas.map((compra) => buscarMembroExistente(compra.user))
  );
  const indiceNaoEncontrado = membros.findIndex((membro) => !membro);

  if (indiceNaoEncontrado !== -1) {
    const erro = new Error("Usuário não encontrado no cadastro de membros.");
    erro.code = "membro-nao-encontrado";
    erro.user = normalizarUser(comprasConsolidadas[indiceNaoEncontrado].user);
    throw erro;
  }

  const batch = writeBatch(db);
  const metadadosCriador = obterMetadadosCriador();
  const comprasRegistradas = [];
  const pontosPorMembro = new Map();

  for (const [indice, compra] of comprasConsolidadas.entries()) {
    const membro = membros[indice];
    const userNormalizado = normalizarUser(membro.user || compra.user);
    const pontosRemovidos = Math.abs(Number(compra.pontos || 0)) * -1;
    const compraTexto = compra.compra || "";
    const nomeMembro = membro.nome || compra.nome;
    const registroRef = doc(collection(db, "lojaLunar"));

    batch.set(registroRef, {
      semana,
      nome: nomeMembro,
      user: userNormalizado,
      pontos: pontosRemovidos,
      compra: compraTexto,
      criadoEm: serverTimestamp(),
      ...metadadosCriador
    });

    adicionarHistoricoNoBatch(batch, {
      semana,
      nome: nomeMembro,
      user: userNormalizado,
      categoria: "lojaLunar",
      pontos: pontosRemovidos,
      origem: compraTexto ? `Loja Lunar: ${compraTexto}` : "Loja Lunar"
    });

    const chaveMembro = userNormalizado;
    const atual = pontosPorMembro.get(chaveMembro) || { nome: nomeMembro, pontos: 0 };
    atual.pontos += pontosRemovidos;
    pontosPorMembro.set(chaveMembro, atual);

    comprasRegistradas.push({
      nome: nomeMembro,
      user: userNormalizado,
      pontos: pontosRemovidos,
      compra: compraTexto
    });
  }

  for (const [user, dados] of pontosPorMembro) {
    await somarPontuacaoGeralNoBatch(batch, {
      semana,
      nome: dados.nome,
      user,
      categoria: "lojaLunar",
      pontos: dados.pontos
    });
  }

  await batch.commit();
  await excluirCadastrosComSaldoZerado(
    comprasRegistradas.map((compra) => compra.user)
  );

  return comprasRegistradas;
}

export async function registrarLeituraLunar({
  semana,
  membros
}) {
  return await registrarPontuacaoFixa({
    semana,
    membros,
    categoria: "leituraLunar",
    pontos: 50,
    colecao: "leituraLunar",
    origem: "Leitura Lunar"
  });
}

export async function registrarChuvaEstrelas({
  semana,
  membros
}) {
  return await registrarPontuacaoFixa({
    semana,
    membros,
    categoria: "chuvaEstrelas",
    pontos: 100,
    colecao: "chuvaEstrelas",
    origem: "Chuva de Estrelas"
  });
}

export async function registrarAjusteManual({
  semana,
  nome,
  user,
  tipo,
  pontos,
  motivo = ""
}) {
  const resultados = await registrarAjustesManuais({
    semana,
    ajustes: [
      {
        nome,
        user,
        tipo,
        pontos,
        motivo
      }
    ]
  });

  return resultados[0];
}

export async function registrarAjustesManuais({
  semana,
  ajustes
}) {
  const batch = writeBatch(db);
  const resultados = [];
  const metadadosCriador = obterMetadadosCriador();
  const ajustesPorMembro = new Map();

  for (const ajuste of ajustes) {
    const userNormalizado = normalizarUser(ajuste.user);

    const pontosBase = Math.abs(Number(ajuste.pontos || 0));
    const pontosFinais = ajuste.tipo === "remover" ? pontosBase * -1 : pontosBase;
    const ajusteRef = doc(collection(db, "ajustesManuais"));
    const motivo = ajuste.motivo || "";

    batch.set(ajusteRef, {
      semana,
      nome: ajuste.nome,
      user: userNormalizado,
      tipo: ajuste.tipo,
      pontos: pontosFinais,
      motivo,
      criadoEm: serverTimestamp(),
      ...metadadosCriador
    });

    const membroId = criarIdSeguro(userNormalizado);
    const ajusteAgrupado = ajustesPorMembro.get(membroId) || {
      nome: ajuste.nome,
      user: userNormalizado,
      pontos: 0
    };

    ajusteAgrupado.nome = ajuste.nome;
    ajusteAgrupado.user = userNormalizado;
    ajusteAgrupado.pontos += pontosFinais;
    ajustesPorMembro.set(membroId, ajusteAgrupado);

    adicionarHistoricoNoBatch(batch, {
      semana,
      nome: ajuste.nome,
      user: userNormalizado,
      categoria: "ajustes",
      pontos: pontosFinais,
      origem: motivo ? `Ajuste manual: ${motivo}` : "Ajuste manual"
    });

    resultados.push({
      semana,
      nome: ajuste.nome,
      user: userNormalizado,
      tipo: ajuste.tipo,
      pontos: pontosFinais,
      motivo
    });
  }

  for (const ajusteAgrupado of ajustesPorMembro.values()) {
    const nomeSeguro = ajusteAgrupado.user.replace(/^@/, "").trim();

    await prepararMembroNoBatch(batch, {
      nome: nomeSeguro,
      user: ajusteAgrupado.user,
      atualizarUser: true
    });

    await somarPontuacaoGeralNoBatch(batch, {
      semana,
      nome: nomeSeguro,
      user: ajusteAgrupado.user,
      categoria: "ajustes",
      pontos: ajusteAgrupado.pontos,
      atualizarUser: true
    });
  }

  await batch.commit();
  await excluirCadastrosComSaldoZerado(
    resultados.map((resultado) => resultado.user)
  );

  return resultados;
}

export async function somarPontuacaoGeral({
  semana,
  nome,
  user,
  categoria,
  pontos,
  origem = ""
}) {
  const batch = writeBatch(db);

  await somarPontuacaoGeralNoBatch(batch, {
    semana,
    nome,
    user,
    categoria,
    pontos
  });

  adicionarHistoricoNoBatch(batch, {
    semana,
    nome,
    user,
    categoria,
    pontos,
    origem
  });

  await batch.commit();
  await excluirCadastrosComSaldoZerado([user]);
}

export async function listarUltimosEnviosSubs() {
  const snapshot = await getDocs(collection(db, "enviosSubs"));

  const lista = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  })).map((envio) => ({
    ...envio,
    sub: normalizarNomeSub(envio.sub)
  }));

  return ordenarPorCriadoEmDesc(lista);
}

export async function listarEnviosSubs(semana = "") {
  let consulta = collection(db, "enviosSubs");

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  const lista = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  })).map((envio) => ({
    ...envio,
    sub: normalizarNomeSub(envio.sub)
  }));

  return ordenarPorCriadoEmDesc(lista);
}

export async function listarHistoricoFichasSub(sub, limite = 10) {
  const subNormalizado = normalizarNomeSub(sub);

  if (!subNormalizado) {
    return [];
  }

  const envios = (await listarEnviosSubs())
    .filter((envio) => envio.sub === subNormalizado)
    .slice(0, limite);

  if (!envios.length) {
    return [];
  }

  const idsEnvio = new Set(envios.map((envio) => envio.id));
  const snapshot = await getDocs(collection(db, "pontuacoesSubs"));
  const membrosPorEnvio = new Map();

  for (const documento of snapshot.docs) {
    const pontuacao = documento.data();

    if (!idsEnvio.has(pontuacao.envioId)) {
      continue;
    }

    const membros = membrosPorEnvio.get(pontuacao.envioId) || [];

    membros.push({
      id: documento.id,
      ...pontuacao,
      user: normalizarUser(pontuacao.user || "")
    });

    membrosPorEnvio.set(pontuacao.envioId, membros);
  }

  return envios.map((envio) => ({
    ...envio,
    membros: (membrosPorEnvio.get(envio.id) || []).sort((a, b) => {
      return String(a.nome || "").localeCompare(String(b.nome || ""));
    })
  }));
}

export async function listarEnviosCategoria({
  colecao,
  semana = ""
}) {
  const nomeColecao = `envios_${colecao}`;
  let consulta = collection(db, nomeColecao);

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  const lista = snapshot.docs.map((documento) => ({
    id: documento.id,
    colecao,
    ...documento.data()
  }));

  return ordenarPorCriadoEmDesc(lista);
}

export async function listarPontuacoesSubs(semana = "", sub = "") {
  let consulta = collection(db, "pontuacoesSubs");

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  let pontuacoes = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  })).map((pontuacao) => ({
    ...pontuacao,
    sub: normalizarNomeSub(pontuacao.sub)
  }));

  if (sub) {
    const subNormalizado = normalizarNomeSub(sub);

    pontuacoes = pontuacoes.filter((pontuacao) => pontuacao.sub === subNormalizado);
  }

  return ordenarPorCriadoEmDesc(pontuacoes);
}

export async function listarPontuacaoGeral(semana = "") {
  let consulta = collection(db, "pontuacaoGeral");

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  return ordenarPorTotalDesc(
    snapshot.docs.map((documento) => ({
      id: documento.id,
      ...documento.data()
    }))
  );
}

export async function listarPontuacoesCategoria({
  colecao,
  semana = ""
}) {
  let consulta = collection(db, colecao);

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  const lista = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  }));

  return ordenarPorCriadoEmDesc(lista);
}

export async function listarAjustesManuais(semana = "") {
  let consulta = collection(db, "ajustesManuais");

  if (semana) {
    consulta = query(consulta, where("semana", "==", semana));
  }

  const snapshot = await getDocs(consulta);

  const lista = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  }));

  return ordenarPorCriadoEmDesc(lista);
}

export async function listarHistoricoPorUser({
  user,
  semana = "",
  limite = 0,
  incluirOcultos = true
}) {
  const userNormalizado = normalizarUser(user);

  let consulta = query(
    collection(db, "historicoPontuacoes"),
    where("user", "==", userNormalizado)
  );

  const snapshot = await getDocs(consulta);

  let historico = snapshot.docs.map((documento) => ({
    id: documento.id,
    ...documento.data()
  }));

  if (semana) {
    historico = historico.filter((item) => item.semana === semana);
  }

  if (!incluirOcultos) {
    historico = historico.filter((item) => item.ocultoParaOutros !== true);
  }

  const historicoOrdenado = ordenarPorCriadoEmDesc(historico);
  const limiteSeguro = Math.max(0, Math.trunc(Number(limite) || 0));

  return limiteSeguro > 0
    ? historicoOrdenado.slice(0, limiteSeguro)
    : historicoOrdenado;
}

export async function limparPontuacoesCategoriaSemana({
  colecao,
  semana
}) {
  if (!colecao || !semana) {
    throw new Error("Coleção ou semana não informada.");
  }

  const batch = writeBatch(db);

  const registrosSnapshot = await getDocs(
    query(collection(db, colecao), where("semana", "==", semana))
  );

  let registrosRemovidos = 0;

  for (const documento of registrosSnapshot.docs) {
    const dados = documento.data();

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, colecao, documento.id));
    registrosRemovidos++;
  }

  const enviosColecao = `envios_${colecao}`;

  const enviosSnapshot = await getDocs(
    query(collection(db, enviosColecao), where("semana", "==", semana))
  );

  let enviosRemovidos = 0;

  for (const documento of enviosSnapshot.docs) {
    const dados = documento.data();

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, enviosColecao, documento.id));
    enviosRemovidos++;
  }

  await batch.commit();

  return {
    registrosRemovidos,
    enviosRemovidos
  };
}

export async function limparPontuacoesSubsSemana({
  semana
}) {
  if (!semana) {
    throw new Error("Semana não informada.");
  }

  const batch = writeBatch(db);

  const pontuacoesSnapshot = await getDocs(
    query(collection(db, "pontuacoesSubs"), where("semana", "==", semana))
  );

  let registrosRemovidos = 0;

  for (const documento of pontuacoesSnapshot.docs) {
    const dados = documento.data();

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, "pontuacoesSubs", documento.id));
    registrosRemovidos++;
  }

  const enviosSnapshot = await getDocs(
    query(collection(db, "enviosSubs"), where("semana", "==", semana))
  );

  let enviosRemovidos = 0;

  for (const documento of enviosSnapshot.docs) {
    const dados = documento.data();

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, "enviosSubs", documento.id));
    enviosRemovidos++;
  }

  await batch.commit();

  return {
    registrosRemovidos,
    enviosRemovidos
  };
}

export async function limparPontuacoesSubSemana({
  semana,
  sub
}) {
  if (!semana || !sub) {
    throw new Error("Semana ou sub não informado.");
  }

  const batch = writeBatch(db);
  const subNormalizado = normalizarNomeSub(sub);

  const pontuacoesSnapshot = await getDocs(
    query(
      collection(db, "pontuacoesSubs"),
      where("semana", "==", semana)
    )
  );

  let registrosRemovidos = 0;

  for (const documento of pontuacoesSnapshot.docs) {
    const dados = documento.data();

    if (normalizarNomeSub(dados.sub) !== subNormalizado) {
      continue;
    }

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, "pontuacoesSubs", documento.id));
    registrosRemovidos++;
  }

  const enviosSnapshot = await getDocs(
    query(
      collection(db, "enviosSubs"),
      where("semana", "==", semana)
    )
  );

  let enviosRemovidos = 0;

  for (const documento of enviosSnapshot.docs) {
    const dados = documento.data();

    if (normalizarNomeSub(dados.sub) !== subNormalizado) {
      continue;
    }

    if (!usuarioAtualPodeRemoverRegistro(dados)) {
      continue;
    }

    batch.delete(doc(db, "enviosSubs", documento.id));
    enviosRemovidos++;
  }

  await batch.commit();

  return {
    registrosRemovidos,
    enviosRemovidos
  };
}
