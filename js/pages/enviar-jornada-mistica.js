import {
  iniciarEnvioCategoriaVariavel
} from "./categoria-variavel-envio.js";

import {
  lerListaJornadaMistica
} from "./jornada-mistica-parser.js";

import { buscarMembroPorUser } from "../services/membros.service.js";

async function lerListaComNomes(texto) {
  const membros = lerListaJornadaMistica(texto);
  const nomes = new Map(membros.filter((membro) => membro.nome)
    .map((membro) => [membro.user, membro.nome]));
  const usersSemNome = new Set(membros.map((membro) => membro.user)
    .filter((user) => !nomes.has(user)));

  await Promise.all(Array.from(usersSemNome, async (user) => {
    const membro = await buscarMembroPorUser(user);
    nomes.set(user, membro?.nome || "");
  }));

  return membros.map((membro) => ({
    ...membro,
    nome: membro.nome || nomes.get(membro.user)
  }));
}

iniciarEnvioCategoriaVariavel({
  formId: "categoriaForm",
  listaTextoId: "listaTexto",
  membersListId: "membersList",
  addMemberBtnId: "addMemberBtn",
  lerListaBtnId: "lerListaBtn",
  messageId: "categoriaMessage",
  categoria: "jornadaMistica",
  colecao: "jornadaMistica",
  origem: "Jornada Mística",
  pontosLabel: "Pontos",
  descricaoLabel: "Justificativa ou detalhes da ficha",
  submitText: "Enviar Jornada Mística",
  lerLista: lerListaComNomes,
  mensagemListaInvalida: "Confira os campos da ficha ou use User - Justificativa - pontos, um por linha."
});
