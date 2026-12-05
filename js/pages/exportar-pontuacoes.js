import {
  configurarBotaoLogout,
  configurarMenuPorPermissao,
  exigirSuperadmin
} from "../core/auth.js";

import {
  agruparPontuacoesParaExportacao,
  criarTextoExportacaoPontuacoes
} from "../core/exportacao-pontuacoes.js";

import {
  mostrarMensagem
} from "../core/utils.js";

import {
  listarPontuacaoGeral
} from "../services/pontuacoes.service.js";

import {
  listarMembros
} from "../services/membros.service.js";

const exportarPontuacoesBtn = document.getElementById("exportarPontuacoesBtn");
const totalUsuariosExportacao = document.getElementById("totalUsuariosExportacao");
const exportacaoMessage = document.getElementById("exportacaoMessage");

let pontuacoesParaExportacao = [];

configurarBotaoLogout();

function baixarArquivoTxt(conteudo) {
  const blob = new Blob(["\uFEFF", conteudo], {
    type: "text/plain;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const data = new Date().toISOString().slice(0, 10);

  link.href = url;
  link.download = `pontuacoes-${data}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

exportarPontuacoesBtn.addEventListener("click", () => {
  if (pontuacoesParaExportacao.length === 0) {
    mostrarMensagem(
      exportacaoMessage,
      "Nenhuma pontuação foi encontrada para exportar.",
      "error"
    );
    return;
  }

  const conteudo = criarTextoExportacaoPontuacoes(pontuacoesParaExportacao);

  baixarArquivoTxt(conteudo);
  mostrarMensagem(
    exportacaoMessage,
    `Arquivo exportado com ${pontuacoesParaExportacao.length} usuário(s).`,
    "success"
  );
});

async function carregarPontuacoesParaExportacao() {
  try {
    const usuarioAtual = await exigirSuperadmin();

    if (!usuarioAtual) {
      return;
    }

    await configurarMenuPorPermissao();

    const [registros, membros] = await Promise.all([
      listarPontuacaoGeral(),
      listarMembros()
    ]);

    pontuacoesParaExportacao = agruparPontuacoesParaExportacao(registros, membros);
    totalUsuariosExportacao.textContent =
      `Usuários encontrados: ${pontuacoesParaExportacao.length}`;

    exportarPontuacoesBtn.disabled = pontuacoesParaExportacao.length === 0;
  } catch (erro) {
    console.error(erro);
    exportarPontuacoesBtn.disabled = true;

    mostrarMensagem(
      exportacaoMessage,
      "Erro ao carregar as pontuações. Tente novamente.",
      "error"
    );
  }
}

carregarPontuacoesParaExportacao();
