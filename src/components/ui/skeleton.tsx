import { cn } from "@/lib/utils"

// Etapa 12 › Carregando: blocos em `--surface-muted`, raio 4 (o `.skel` mora em components.css).
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("skel animate-pulse", className)}
      {...props}
    />
  )
}

export { Skeleton }
