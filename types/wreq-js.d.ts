declare module "wreq-js" {
  export function fetch(
    input: string | URL | Request,
    init?: RequestInit & { impersonate?: string },
  ): Promise<Response>;
}
