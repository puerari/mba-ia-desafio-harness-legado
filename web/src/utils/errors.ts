// Mensagem para a tela a partir de qualquer valor lançado (ApiError, Error ou outro).
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
