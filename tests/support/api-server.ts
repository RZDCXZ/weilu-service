import { serve, type ServerType } from "@hono/node-server";

export type ApiServer = {
  baseUrl: string;
  stop(): Promise<void>;
};

export function startApiServer(
  fetch: Parameters<typeof serve>[0]["fetch"],
): Promise<ApiServer> {
  return new Promise((resolve, reject) => {
    const server: ServerType = serve(
      {
        fetch,
        hostname: "127.0.0.1",
        port: 0,
      },
      (address) => {
        resolve({
          baseUrl: `http://127.0.0.1:${address.port}`,
          stop: () =>
            new Promise<void>((resolveClose, rejectClose) => {
              server.close((error) =>
                error ? rejectClose(error) : resolveClose(),
              );
            }),
        });
      },
    );
    server.once("error", reject);
  });
}
