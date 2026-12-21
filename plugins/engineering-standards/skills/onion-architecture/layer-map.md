# Layer map — the rings in detail

What each ring holds, how to recognise it in an unfamiliar project, and which exceptions are normal. The examples use an order system; the names are only illustrations.

## Finding the rings

Folder names are a hint for the first look, not proof. Decide by what the code does.

| Ring | Often named | In NestJS | Recognise it by |
|------|-------------|-----------|-----------------|
| Core | `domain`, `core`, `model`, `entities` | Plain classes and functions | No I/O and no `await` on the outside world; easy to test without fakes |
| Ports | `ports`, `contracts`, `interfaces` | Interfaces or abstract classes plus an injection token | Only types, interfaces and schemas |
| Application | `application`, `services`, `use-cases` | `@Injectable()` services | Calls several ports in an order; holds transactions of the process, not SQL |
| Infrastructure | `infrastructure`, `infra`, `adapters`, `persistence`, `db`, `integrations` | Providers bound to a token | Imports an SDK, an ORM or a driver; reads the network, disk or database |
| Transport | `routes`, `controllers`, `http`, `api`, `handlers`, `consumers` | `@Controller()`, `@Resolver()`, message handlers | Knows URLs, status codes, headers, message envelopes |
| Composition root | `container`, `main`, `app`, `bootstrap` | `*.module.ts` files, `main.ts` | Creates concrete classes and hands them to others |

A project may be sliced by feature first (`orders/`, `billing/`) and by ring inside each feature, or the other way round. Both work with the same rules. Write the map down in one or two lines before you place or judge anything, for example: "`src/kitchen` = application, `src/pantry` = repositories, `src/window` = controllers".

## 1. Core

- Pure functions and objects: prices, limits, state transitions, scoring, parsing. Values in, values out.
- It may call a port that is passed in as an argument or a constructor parameter. It never creates one.
- No clock, random numbers or environment variables read directly when the result depends on them: pass the value in, so that a test can choose it.
- **Exception:** a project may decide that one library is part of the core (a decimal or date library, a schema library). It has no I/O, and the decision is written in the project's documents or in the gate.

## 2. Ports

- An interface for each thing the application needs from outside: `PaymentGateway`, `MailSender`, `FileStorage`, `OrderRepository`, `Clock`.
- Name what the app needs, not the vendor: `PaymentGateway`, not `StripeClient`.
- The parameters and results are types of our own. If replacing the library would change the interface, the library leaks.
- A port is small: the methods that the application calls, not everything that the SDK offers.
- Shared data shapes (contracts, DTOs) belong here too. One canonical definition; if another package needs a copy, both change in the same change set.
- **Internal port:** an interface used by one module only may be declared next to its implementation. When a second module needs it, it moves to the shared ports.

## 3. Application

- A service receives its ports through the constructor or as arguments, and orchestrates them.
- **A service that another module needs is published**: exported from the module or bound in the composition root. It takes a small type with the dependencies it needs instead of the whole container, so that the root can build it without a new cycle.
- It throws errors of the application (`OrderNotFound`), not HTTP errors and not errors of a library.
- **Common drift:** routes that query the database directly because the module never got a service. Do not copy it: the first new query is the moment to add the service and the repository.

## 4. Infrastructure

### 4a. Adapters

One adapter per external tool. Examples of tools and the ports in front of them:

| Tool / SDK | Port | Adapter |
|------------|------|---------|
| `stripe` | `PaymentGateway` | `StripePaymentGateway` |
| `nodemailer`, `@sendgrid/mail` | `MailSender` | `SmtpMailSender`, `SendgridMailSender` |
| `@aws-sdk/client-s3`, the file system | `FileStorage` | `S3FileStorage`, `LocalFileStorage` |
| `ioredis` | `Cache` | `RedisCache` |
| `openai`, `@anthropic-ai/sdk` | `TextGenerator` | One class per provider |
| `fetch` to a partner API | `ShippingRates` | `CarrierShippingRates` |
| Environment variables, a secret store | `Config`, `Secrets` | `EnvConfig` |

- The adapter converts in both directions: our types into the SDK's, the SDK's results and errors into ours.
- An adapter must not import a feature module. A constant that both need moves inward or to shared code.
- Not everything next to an adapter is an adapter: a pure parser or a mapping table without I/O belongs in the core or in shared code.

### 4b. Persistence

- Repositories hold every query. They return domain types or DTOs, never a query builder, and preferably not raw ORM rows.
- The database client, table definitions and migrations live in one folder. Repositories import it; services and routes do not.
- A transaction that spans repositories is started through a port (`UnitOfWork`, `transaction(callback)`), so that the service does not see the client.

## 5. Composition root

- Creates adapters and repositories, usually lazily, and binds them to the ports. Tests replace any of them here.
- It can be one container file or one wiring file per module (a NestJS module that says `{ provide: PAYMENT_GATEWAY, useClass: StripePaymentGateway }` is such a file).
- Only wiring: no business decisions, no queries.
- Cross-cutting code (configuration, logging, error base classes, retries) is not a feature. Modules may import it.

## 6. Transport

- Validates the input at the border, calls one service, turns the result into a response. Status codes and headers stay here.
- It never imports an adapter, a repository or the database client.
- A queue consumer, a scheduled job and a CLI command are transport too: the same rules apply.

## Adding an external dependency

1. **Port** — an interface named for the need, with no vendor in its shape.
2. **Adapter** — one class that wraps the SDK and implements the port. The SDK is imported in this file only.
3. **Fake** — an in-memory implementation of the port for tests.
4. **Wire** — bind the adapter to the port in the composition root; secrets and configuration are read there, not in the adapter's callers.
5. **Consume** — services receive the port; they never import the SDK or the adapter.
6. **Gate** — if the project has one, add the package to its list of I/O packages, so that core and ports stay unable to import it.
