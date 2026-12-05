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

export function calcularPontuacoesPorMembro(
  registros,
  membros,
  { incluirSaldoZero = false } = {}
) {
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

    if (!totaisPorIdSeguro.has(userIdSeguro)) {
      totaisPorIdSeguro.set(userIdSeguro, {
        user: userAtual,
        totalGeral: 0,
        categorias: Object.fromEntries(
          CAMPOS_CATEGORIAS.map((campo) => [campo, 0])
        )
      });
    }

    const total = totaisPorIdSeguro.get(userIdSeguro);

    total.user = userAtual;
    total.totalGeral = arredondarPontos(
      total.totalGeral + obterNumero(registro.totalGeral)
    );

    for (const campo of CAMPOS_CATEGORIAS) {
      total.categorias[campo] = arredondarPontos(
        total.categorias[campo] + obterNumero(registro[campo])
      );
    }
  }

  return Array.from(totaisPorIdSeguro.values())
    .map((total) => {
      const valoresCategorias = Object.values(total.categorias);
      const temCategoriaRegistrada = valoresCategorias.some((valor) => valor !== 0);
      const pontosCategorias = valoresCategorias.reduce((soma, valor) => soma + valor, 0);

      return {
        user: total.user,
        pontos: arredondarPontos(
          temCategoriaRegistrada ? pontosCategorias : total.totalGeral
        )
      };
    })
    .filter(({ pontos }) => incluirSaldoZero || pontos !== 0)
    .sort((a, b) => a.user.localeCompare(b.user, "pt-BR"));
}

export function agruparPontuacoesParaExportacao(registros, membros) {
  return calcularPontuacoesPorMembro(registros, membros);
}

export function criarTextoExportacaoPontuacoes(pontuacoes) {
  return pontuacoes
    .map(({ user, pontos }) => `${user}, ${pontos}`)
    .join("\n");
}
