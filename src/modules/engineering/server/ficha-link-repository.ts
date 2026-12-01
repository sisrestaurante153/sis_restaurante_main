import "server-only";
import { getPrismaClient } from "@/modules/platform/infra/prisma";
import { getServerEnv } from "@/modules/platform/server/env";
import { rankFichaCandidates, type FichaCandidate } from "@/modules/engineering/domain/ficha-link-matching";

const SELLABLE_TYPES = ["prato", "porcao", "marmita", "combo"] as const;

export interface PendingFichaItem {
  itemId: string;
  itemName: string;
  itemType: string;
  candidates: FichaCandidate[];
}

// Lista, sempre calculada ao vivo (sem cache), todo item vendavel sem ficha
// tecnica ativa que ja teve pelo menos uma venda registrada, com ate 3
// fichas existentes (de outros itens) sugeridas como candidatas por
// semelhanca de nome. Itens so cadastrados no cardapio (sem nenhuma venda
// ainda) ficam de fora - sao cadastro novo esperando ficha, nao pendencia
// urgente de custo/relatorio (pedido explicito do cliente, 2026-10-26).
export async function listPendingFichaItems(restaurantId: string): Promise<PendingFichaItem[]> {
  const env = getServerEnv();
  const prisma = getPrismaClient(env.DATABASE_URL);

  if (!prisma) {
    return [];
  }

  const [pendingItems, candidatePool] = await Promise.all([
    prisma.item.findMany({
      where: {
        cd_restaurante: restaurantId,
        sn_ativo: true,
        tp_item: { in: [...SELLABLE_TYPES] },
        fichasResultantes: { none: { tp_status: "ativa" } },
        vendas: { some: {} },
        // Combos de refrigerante 350ml (ex: BrigoCola, PudiCola) nao tem ficha
        // propria para vincular - pedido do cliente (2026-12-01).
        NOT: { nm_item: { contains: "refrigerante 350ml", mode: "insensitive" } }
      },
      select: { cd_item: true, nm_item: true, tp_item: true },
      orderBy: { nm_item: "asc" }
    }),
    prisma.item.findMany({
      where: {
        cd_restaurante: restaurantId,
        sn_ativo: true,
        fichasResultantes: { some: { tp_status: "ativa" } }
      },
      select: {
        cd_item: true,
        nm_item: true,
        fichasResultantes: {
          where: { tp_status: "ativa" },
          select: { cd_ficha_tecnica: true, nm_exibicao: true },
          take: 1
        }
      }
    })
  ]);

  // Usa o nome de exibicao da ficha quando ele existe e diverge do nome do
  // item (comum em fichas antigas) - comparar/mostrar pelo nm_item puro faz
  // a sugestao de match (e a propria busca manual) ignorar ou rotular errado
  // candidatas obvias, ex: ficha "Porcao polenta frita (sab)" cujo item na
  // verdade se chama "Polenta Frita 150g".
  const candidateSources = candidatePool
    .filter((item) => item.fichasResultantes.length > 0)
    .map((item) => {
      const displayName = item.fichasResultantes[0].nm_exibicao?.trim();
      return {
        itemId: item.cd_item,
        itemName: displayName && displayName.length > 0 ? displayName : item.nm_item,
        ownerItemName: item.nm_item,
        fichaId: item.fichasResultantes[0].cd_ficha_tecnica
      };
    });

  const salesByOwnerId = await countSalesByItem(
    prisma,
    restaurantId,
    candidateSources.map((candidate) => candidate.itemId)
  );

  // Quantas fichas usam cada item candidato como ingrediente - exibido como
  // aviso antes de reatribuir (vincular nao clona, entao reatribuir uma
  // ficha que e insumo de outras receitas afeta essas receitas tambem).
  const usageCounts = await prisma.fichaComponente.groupBy({
    by: ["cd_item_componente"],
    where: {
      cd_item_componente: { in: candidateSources.map((candidate) => candidate.itemId) },
      fichaTecnica: { cd_restaurante: restaurantId }
    },
    _count: { cd_item_componente: true }
  });
  const usageByItemId = new Map(usageCounts.map((row) => [row.cd_item_componente, row._count.cd_item_componente]));

  return pendingItems.map((item) => ({
    itemId: item.cd_item,
    itemName: item.nm_item,
    itemType: item.tp_item,
    candidates: rankFichaCandidates(item.nm_item, candidateSources).map((candidate) => ({
      ...candidate,
      usedAsIngredientCount: usageByItemId.get(candidate.itemId) ?? 0,
      ownerSalesCount: salesByOwnerId.get(candidate.itemId) ?? 0
    }))
  }));
}

async function countSalesByItem(
  prisma: NonNullable<ReturnType<typeof getPrismaClient>>,
  restaurantId: string,
  itemIds: string[]
) {
  const rows = await prisma.venda.groupBy({
    by: ["cd_item"],
    where: { cd_restaurante: restaurantId, cd_item: { in: itemIds } },
    _count: { _all: true }
  });
  return new Map(rows.map((row) => [row.cd_item, row._count._all]));
}

export interface SearchableFicha {
  fichaId: string;
  itemId: string;
  itemName: string;
  ownerItemName: string;
  ownerSalesCount: number;
  usedAsIngredientCount: number;
}

// Lista toda ficha ativa/rascunho do restaurante, pra busca manual quando a
// sugestao automatica (por semelhanca de nome) nao encontrou nada.
export async function listAllFichasForSearch(restaurantId: string): Promise<SearchableFicha[]> {
  const env = getServerEnv();
  const prisma = getPrismaClient(env.DATABASE_URL);
  if (!prisma) return [];

  const fichas = await prisma.fichaTecnica.findMany({
    where: { cd_restaurante: restaurantId, tp_status: { in: ["ativa", "rascunho"] } },
    select: {
      cd_ficha_tecnica: true,
      nm_exibicao: true,
      itemResultante: { select: { cd_item: true, nm_item: true } }
    },
    orderBy: { itemResultante: { nm_item: "asc" } }
  });

  const itemIds = fichas.map((f) => f.itemResultante.cd_item);
  const usageCounts = await prisma.fichaComponente.groupBy({
    by: ["cd_item_componente"],
    where: { cd_item_componente: { in: itemIds }, fichaTecnica: { cd_restaurante: restaurantId } },
    _count: { cd_item_componente: true }
  });
  const usageByItemId = new Map(usageCounts.map((row) => [row.cd_item_componente, row._count.cd_item_componente]));
  const salesByOwnerId = await countSalesByItem(prisma, restaurantId, itemIds);

  return fichas.map((f) => {
    const displayName = f.nm_exibicao?.trim();
    return {
      fichaId: f.cd_ficha_tecnica,
      itemId: f.itemResultante.cd_item,
      // Nome de exibicao da ficha quando existe e diverge do item - ver
      // comentario em listPendingFichaItems sobre o mesmo problema.
      itemName: displayName && displayName.length > 0 ? displayName : f.itemResultante.nm_item,
      ownerItemName: f.itemResultante.nm_item,
      ownerSalesCount: salesByOwnerId.get(f.itemResultante.cd_item) ?? 0,
      usedAsIngredientCount: usageByItemId.get(f.itemResultante.cd_item) ?? 0
    };
  });
}
