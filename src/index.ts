import {
  ContactsDirectoryAdapter,
  LibSignalE2EEAdapter,
  PushNotificationAdapter,
  RBACPrivacyGuardAdapter,
  WebRTCVoIPAdapter,
  WhatsAppGraphCloudAdapter,
} from './adapters.js';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import axios from 'axios';
import { randomUUID } from 'node:crypto';
import { GroupEventManager, WhatsAppCommunityManager } from './managers.js';
import { InMemoryCommunityRepository } from './repository.js';

export class CommunityApiController {
  constructor(
    private readonly communitySvc: WhatsAppCommunityManager,
    private readonly eventSvc: GroupEventManager,
    private readonly policy: RBACPrivacyGuardAdapter
  ) {}

  async postCreateCommunity(req: {
    userId: string;
    accountType: 'CONSUMER' | 'BUSINESS';
    phoneNumber: string;
    body: { name: string; description?: string; iconUrl?: string };
  }) {
    return this.communitySvc.createCommunity(
      req.userId,
      req.accountType,
      req.phoneNumber,
      req.body.name,
      req.body.description,
      req.body.iconUrl
    );
  }

  async getMaskedMemberPhone(req: {
    userId: string;
    params: { targetUserId: string; communityId: string };
  }) {
    return {
      phone: await this.policy.maskPhoneNumber(
        req.userId,
        req.params.targetUserId,
        req.params.communityId
      ),
    };
  }
}

export class CommunityClientViewModel {
  constructor(private readonly controller: CommunityApiController) {}

  async onCreateCommunitySubmit(form: { name: string; description: string }) {
    const created = await this.controller.postCreateCommunity({
      userId: 'usr-001',
      accountType: 'CONSUMER',
      phoneNumber: '+923001234567',
      body: form,
    });
    return { uiState: 'ACTIVE_COMMUNITY_LOADED', data: created };
  }
}

export async function startServer(): Promise<void> {
  const dbRepo = new InMemoryCommunityRepository();
  const localMessages: Array<{
    id: string;
    recipient: string;
    text: string;
    status: 'QUEUED' | 'DELIVERED';
    createdAt: string;
  }> = [];
  const graphApi = new WhatsAppGraphCloudAdapter(
    'https://graph.facebook.com',
    process.env.WA_TOKEN ?? ''
  );
  const signalE2ee = new LibSignalE2EEAdapter();
  const voipGateway = new WebRTCVoIPAdapter();
  const pushGateway = new PushNotificationAdapter();
  const contactsSdk = new ContactsDirectoryAdapter(
    new Map([['usr-001', new Set(['usr-002'])]])
  );
  const policyGuard = new RBACPrivacyGuardAdapter(dbRepo, contactsSdk);
  const communityService = new WhatsAppCommunityManager(
    dbRepo,
    policyGuard,
    graphApi,
    signalE2ee
  );
  const eventService = new GroupEventManager(
    dbRepo,
    voipGateway,
    pushGateway
  );
  const controller = new CommunityApiController(
    communityService,
    eventService,
    policyGuard
  );
  const viewModel = new CommunityClientViewModel(controller);

  const server = http.createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Access-Control-Allow-Origin', '*');

    if (request.method === 'POST' && request.url === '/api/community') {
      try {
        let body = '';
        for await (const chunk of request) body += chunk.toString();
        const form = JSON.parse(body || '{}') as {
          name: string;
          description?: string;
        };
        const result = await viewModel.onCreateCommunitySubmit({
          name: form.name,
          description: form.description ?? '',
        });
        response.statusCode = 200;
        response.end(JSON.stringify(result));
      } catch (error) {
        response.statusCode = 400;
        response.end(JSON.stringify({
          error: error instanceof Error ? error.message : 'Invalid request',
        }));
      }
      return;
    }

    if (request.method === 'GET' && request.url === '/api/health') {
      response.statusCode = 200;
      response.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (request.method === 'GET' && request.url === '/api/config') {
      response.statusCode = 200;
      response.end(JSON.stringify({
        waConfigured: Boolean(
          process.env.WA_TOKEN &&
          process.env.WA_PHONE_NUMBER_ID
        ),
        apiVersion: process.env.WA_API_VERSION ?? 'v21.0',
      }));
      return;
    }

    if (request.method === 'POST' && request.url === '/api/messages') {
      try {
        let body = '';
        for await (const chunk of request) body += chunk.toString();
        const payload = JSON.parse(body || '{}') as {
          recipient?: string;
          text?: string;
        };
        if (!payload.recipient || !payload.text) {
          response.statusCode = 400;
          response.end(JSON.stringify({
            error: 'Recipient and message text are required.',
          }));
          return;
        }
        const message = {
          id: randomUUID(),
          recipient: payload.recipient,
          text: payload.text,
          status: 'DELIVERED' as const,
          createdAt: new Date().toISOString(),
        };
        localMessages.unshift(message);
        response.statusCode = 201;
        response.end(JSON.stringify(message));
      } catch (error) {
        response.statusCode = 400;
        response.end(JSON.stringify({
          error: error instanceof Error ? error.message : 'Invalid message',
        }));
      }
      return;
    }

    if (request.method === 'GET' && request.url === '/api/messages') {
      response.statusCode = 200;
      response.end(JSON.stringify(localMessages));
      return;
    }

    if (request.method === 'POST' && request.url === '/api/wa/send') {
      try {
        if (!process.env.WA_TOKEN || !process.env.WA_PHONE_NUMBER_ID) {
          response.statusCode = 503;
          response.end(JSON.stringify({
            error: 'WhatsApp API is not configured. Set WA_TOKEN and WA_PHONE_NUMBER_ID.',
          }));
          return;
        }
        let body = '';
        for await (const chunk of request) body += chunk.toString();
        const payload = JSON.parse(body || '{}') as {
          to?: string;
          text?: string;
          template?: { name: string; languageCode?: string };
        };
        if (!payload.to) throw new Error('WhatsApp recipient is required.');
        const messagePayload = payload.template
          ? {
              messaging_product: 'whatsapp',
              to: payload.to,
              type: 'template',
              template: {
                name: payload.template.name,
                language: { code: payload.template.languageCode ?? 'en_US' },
              },
            }
          : {
              messaging_product: 'whatsapp',
              to: payload.to,
              type: 'text',
              text: { body: payload.text ?? '' },
            };
        const apiVersion = process.env.WA_API_VERSION ?? 'v21.0';
        const result = await axios.post(
          `https://graph.facebook.com/${apiVersion}/${process.env.WA_PHONE_NUMBER_ID}/messages`,
          messagePayload,
          {
            headers: {
              Authorization: `Bearer ${process.env.WA_TOKEN}`,
              'Content-Type': 'application/json',
            },
            timeout: 30_000,
          }
        );
        response.statusCode = 200;
        response.end(JSON.stringify(result.data));
      } catch (error) {
        const status = axios.isAxiosError(error)
          ? error.response?.status
          : undefined;
        response.statusCode =
          status && status >= 400 ? status : 400;
        response.end(JSON.stringify({
          error: axios.isAxiosError(error)
            ? error.response?.data ?? error.message
            : error instanceof Error
              ? error.message
              : 'WhatsApp send failed',
        }));
      }
      return;
    }

    if (request.method === 'GET' && request.url?.startsWith('/webhook')) {
      const url = new URL(
        request.url,
        `http://${request.headers.host ?? 'localhost'}`
      );
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (
        mode === 'subscribe' &&
        token &&
        token === process.env.WA_WEBHOOK_VERIFY_TOKEN
      ) {
        response.statusCode = 200;
        response.setHeader('Content-Type', 'text/plain');
        response.end(challenge ?? '');
      } else {
        response.statusCode = 403;
        response.end(JSON.stringify({ error: 'Webhook verification failed' }));
      }
      return;
    }

    if (request.method === 'POST' && request.url === '/webhook') {
      let body = '';
      for await (const chunk of request) body += chunk.toString();
      console.log(`[WhatsApp webhook] ${body}`);
      response.statusCode = 200;
      response.end(JSON.stringify({ received: true }));
      return;
    }

    if (request.method === 'GET') {
      const publicFiles: Record<string, { file: string; type: string }> = {
        '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
        '/styles.css': { file: 'styles.css', type: 'text/css; charset=utf-8' },
        '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
      };
      const publicFile = publicFiles[request.url ?? '/'];
      if (publicFile) {
        try {
          const content = await readFile(
            path.join(process.cwd(), 'public', publicFile.file)
          );
          response.setHeader('Content-Type', publicFile.type);
          response.statusCode = 200;
          response.end(content);
        } catch {
          response.statusCode = 500;
          response.end(JSON.stringify({ error: 'Prototype assets unavailable' }));
        }
        return;
      }
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ error: 'Not found' }));
  });

  const port = Number(process.env.PORT ?? 3000);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  });
  console.log(`WhatsApp Community Demo: http://localhost:${port}`);
}

async function main(): Promise<void> {
  const dbRepo = new InMemoryCommunityRepository();
  const graphApi = new WhatsAppGraphCloudAdapter(
    'https://graph.facebook.com',
    process.env.WA_TOKEN ?? ''
  );
  const signalE2ee = new LibSignalE2EEAdapter();
  const voipGateway = new WebRTCVoIPAdapter();
  const pushGateway = new PushNotificationAdapter();
  const contactsSdk = new ContactsDirectoryAdapter(
    new Map([['usr-001', new Set(['usr-002'])]])
  );
  const policyGuard = new RBACPrivacyGuardAdapter(dbRepo, contactsSdk);
  const communityService = new WhatsAppCommunityManager(
    dbRepo,
    policyGuard,
    graphApi,
    signalE2ee
  );
  const eventService = new GroupEventManager(
    dbRepo,
    voipGateway,
    pushGateway
  );
  const controller = new CommunityApiController(
    communityService,
    eventService,
    policyGuard
  );
  const viewModel = new CommunityClientViewModel(controller);

  const result = await viewModel.onCreateCommunitySubmit({
    name: 'Community Demo',
    description: 'Runnable in-memory demo',
  });
  console.log(JSON.stringify(result, null, 2));
}

export { main };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--demo')) {
    main().catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
  } else {
    void startServer();
  }
}
