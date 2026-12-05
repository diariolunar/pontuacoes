import {
  criarIdSeguro,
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

export function agruparPontuacoesParaExportacao(registros, membros) {
  const membrosPorIdSeguro = new Map();
  const totaisPorIdSeguro = new Map();

  for (const membro of membros) {
    const user = normalizarUser(membro.user || "");
    const userIdSeguro = criarIdSeguro(user);

    if (userIdSeguro) {
      membrosPorIdSeguro.set(userIdSeguro, user);
    }
  }

  for (const registro of registros) {
    const userIdSeguro = criarIdSeguro(registro.user || "");
    const userAtual = membrosPorIdSeguro.get(userIdSeguro);

    if (!userAtual) {
      continue;
    }

    const totalAtual = totaisPorIdSeguro.get(userIdSeguro)?.pontos || 0;
    const novoTotal = totalAtual + obterTotalRegistro(registro);

    totaisPorIdSeguro.set(userIdSeguro, {
      user: userAtual,
      pontos: arredondarPontos(novoTotal)
    });
  }

  return Array.from(totaisPorIdSeguro.values())
    .filter(({ pontos }) => pontos !== 0)
    .sort((a, b) => a.user.localeCompare(b.user, "pt-BR"));
}

export function criarTextoExportacaoPontuacoes(pontuacoes) {
  return pontuacoes
    .map(({ user, pontos }) => `${user}, ${pontos}`)
    .join("\n");
}
