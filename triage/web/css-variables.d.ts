import "react";

declare module "react" {
  /** Lets `style` set the CSS variables that the stylesheet reads. */
  interface CSSProperties {
    [name: `--${string}`]: string | number;
  }
}
