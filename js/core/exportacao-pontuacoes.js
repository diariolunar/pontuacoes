import {
  normalizarUser
} from "./utils.js";

const CAMPOS_CATEGORIAS = [
  "total_subs",
  "total_leituraLunar",
  "total_chuvaEstrelas",
  "total_adms",
  "total_diarioLunar",
  "total_jornadaMistica",
  "total_ascensao",
  "total_redesSociais",
  "total_divulgacoes",
  "total_casas",
  "total_ajustes",
  "total_lojaLunar"
];

function obterNumero(valor) {
  const numero = Number(valor || 0);

  return Number.isFinite(numero) ? numero : 0;
}

function arredondarPontos(valor) {
  return Math.round((obterNumero(valor) + Number.EPSILON) * 100) / 100;
}

function obterTotalRegistro(registro) {
  const temCategoriaRegistrada = CAMPOS_CATEGORIAS.some((campo) => {
    return obterNumero(registro[campo]) !== 0;
  });

  if (!temCategoriaRegistrada) {
    return arredondarPontos(registro.totalGeral);
  }

  const totalCategorias = CAMPOS_CATEGORIAS.reduce((total, campo) => {
    return total + obterNumero(registro[campo]);
  }, 0);

  return arredondarPontos(totalCategorias);
}

export function agruparPontuacoesParaExportacao(registros) {
  const totaisPorUser = new Map();

  for (const registro of registros) {
    const user = normalizarUser(registro.user || "");

    if (!user) {
      continue;
    }

    const totalAtual = totaisPorUser.get(user) || 0;
    const novoTotal = totalAtual + obterTotalRegistro(registro);

    totaisPorUser.set(user, arredondarPontos(novoTotal));
  }

  return Array.from(totaisPorUser.entries())
    .map(([user, pontos]) => ({ user, pontos }))
    .sort((a, b) => a.user.localeCompare(b.user, "pt-BR"));
}

export function criarTextoExportacaoPontuacoes(pontuacoes) {
  return pontuacoes
    .map(({ user, pontos }) => `${user}, ${pontos}`)
    .join("\n");
}
