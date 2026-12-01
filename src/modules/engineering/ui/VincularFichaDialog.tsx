"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { FichaCandidate } from "@/modules/engineering/domain/ficha-link-matching";
import type { PendingFichaItem } from "@/modules/engineering/server/ficha-link-repository";
import { linkFichaToPendingItemAction } from "@/modules/engineering/server/ficha-link-actions";

interface VincularFichaDialogProps {
  open: boolean;
  item: PendingFichaItem | null;
  onClose: () => void;
  // As sugestoes automaticas (por semelhanca de nome) podem ser todas fracas
  // ou erradas - abre a busca manual por todas as fichas em vez destas.
  onSearchInstead: () => void;
}

export function VincularFichaDialog({
  open,
  item,
  onClose,
  onSearchInstead
}: VincularFichaDialogProps) {
  const [selected, setSelected] = useState<FichaCandidate | null>(null);
  // Segunda etapa: a ficha escolhida ja pertence a outro item, entao o
  // vinculo MOVE a ficha - pede confirmacao explicita antes de enviar.
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setSelected(item?.candidates[0] ?? null);
    setConfirming(false);
  }, [item]);

  if (!item) return null;

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <form action={linkFichaToPendingItemAction}>
        <input
          type="hidden"
          name="sourceFichaId"
          value={selected?.fichaId ?? ""}
        />
        <input type="hidden" name="targetItemId" value={item.itemId} />

        <DialogTitle>Vincular ficha - {item.itemName}</DialogTitle>
        <DialogContent dividers>
          {confirming && selected ? (
            <Stack spacing={2}>
              <Alert severity="warning">
                A ficha &quot;{selected.itemName}&quot; já está vinculada ao
                item &quot;{selected.ownerItemName}&quot;
                {selected.ownerSalesCount
                  ? `, que tem ${selected.ownerSalesCount} ${selected.ownerSalesCount === 1 ? "venda" : "vendas"}`
                  : ""}
                .
              </Alert>
              <Typography variant="body2">
                Ao confirmar, a ficha sai de &quot;{selected.ownerItemName}
                &quot; e passa para &quot;{item.itemName}
                &quot;. &quot;{selected.ownerItemName}&quot; fica sem ficha e
                volta para a lista de pendentes. Deseja continuar?
              </Typography>
            </Stack>
          ) : (
            <Stack spacing={2}>
              <Typography variant="body2" color="text.secondary">
                A ficha escolhida sera vinculada a este item exatamente como
                esta (ingredientes e rendimento nao sao alterados).
              </Typography>
              {selected?.ownerSalesCount ? (
                <Alert severity="warning">
                  Esta ficha hoje pertence a &quot;{selected.ownerItemName}
                  &quot;, que tem {selected.ownerSalesCount}{" "}
                  {selected.ownerSalesCount === 1 ? "venda" : "vendas"}. Ao
                  vincular, esse item fica sem ficha e volta para esta lista.
                </Alert>
              ) : null}
              {selected?.usedAsIngredientCount ? (
                <Alert severity="warning">
                  Essa ficha e usada como ingrediente em{" "}
                  {selected.usedAsIngredientCount}{" "}
                  {selected.usedAsIngredientCount === 1
                    ? "outra receita"
                    : "outras receitas"}
                  . Vincular aqui nao move nem clona a ficha - essas receitas
                  passam a depender deste item junto.
                </Alert>
              ) : null}
              <FormControl>
                <RadioGroup
                  value={selected?.fichaId ?? ""}
                  onChange={(event) =>
                    setSelected(
                      item.candidates.find(
                        (candidate) => candidate.fichaId === event.target.value
                      ) ?? null
                    )
                  }
                >
                  {item.candidates.map((candidate) => (
                    <FormControlLabel
                      key={candidate.fichaId}
                      value={candidate.fichaId}
                      control={<Radio />}
                      label={
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="body2">
                            {candidate.itemName}
                          </Typography>
                          <Chip
                            size="small"
                            color={
                              candidate.strength === "forte"
                                ? "success"
                                : "warning"
                            }
                            label={
                              candidate.strength === "forte"
                                ? "match forte"
                                : "match fraco"
                            }
                          />
                        </Stack>
                      }
                    />
                  ))}
                </RadioGroup>
              </FormControl>
              <Button
                size="small"
                variant="text"
                onClick={onSearchInstead}
                sx={{ alignSelf: "flex-start" }}
              >
                Nenhuma dessas - pesquisar outra ficha
              </Button>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          {confirming ? (
            <>
              <Button variant="outlined" onClick={() => setConfirming(false)}>
                Voltar
              </Button>
              <Button type="submit" variant="contained" color="warning">
                Confirmar vínculo
              </Button>
            </>
          ) : (
            <>
              <Button variant="outlined" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="contained"
                disabled={!selected}
                onClick={() => setConfirming(true)}
              >
                Vincular
              </Button>
            </>
          )}
        </DialogActions>
      </form>
    </Dialog>
  );
}
