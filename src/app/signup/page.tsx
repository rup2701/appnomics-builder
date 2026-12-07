import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { AuthError } from "next-auth";
import { devLoginEnabled, signIn } from "@/auth";
import { REQUEST_ACCESS_HREF } from "@/lib/brand";
import { getUser } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertIcon, GoogleMark } from "@/components/app/AuthIcons";
import { ACCESS_COOKIE, checkCode, normalizeCode } from "@/lib/access-code";
import { offerText } from "@/lib/access-terms";
import { afterSignIn, withArrival, type Arrival } from "@/lib/auth-links";
export const dynamic = "force-dynamic";

/**
 * Create your account: a new person enters the code they were sent (an invite link fills it in: /signup?code=…) and continues
 * with Google. The code is checked here first, so a typo is caught before Google, and kept ten minutes in a cookie for the
 * sign-in step (src/auth.ts). Returning people use /signin.
 */
async function holdCode(fd: FormData, a: Arrival) {
  const code = normalizeCode(String(fd.get("code") ?? ""));
  if (!code || !(await checkCode(code)).ok) redirect(withArrival("/signup", a, "BadCode"));
  (await cookies()).set(ACCESS_COOKIE, code, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
}

export default async function SignUp({ searchParams }: { searchParams: Promise<Arrival & { code?: string; error?: string }> }) {
  const { idea, kind, pack, code: rawCode, error } = await searchParams;
  const arrival: Arrival = { idea, kind, pack };
  const target = afterSignIn(arrival);
  if (await getUser()) redirect(target);

  // A code from an invite link is filled in, and what it gives is said under it. A bad one is simply not filled in.
  const code = rawCode ? normalizeCode(rawCode) : "";
  const checked = code ? await checkCode(code) : null;
  const prefill = checked?.ok ? code : "";
  const offer = checked?.ok ? offerText(checked) : null;

  const google = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const dev = devLoginEnabled();

  async function googleAction(fd: FormData) {
    "use server";
    await holdCode(fd, arrival);
    await signIn("google", { redirectTo: target });
  }
  async function devAction(fd: FormData) {
    "use server";
    await holdCode(fd, arrival);
    try {
      await signIn("dev", { email: String(fd.get("email") ?? ""), redirectTo: target });
    } catch (e) {
      if (e instanceof AuthError) redirect(withArrival("/signup", arrival, "BadCode"));
      throw e;
    }
  }

  return (
    <main className="grid min-h-[100dvh] lg:grid-cols-2">
      <section className="relative flex min-h-[100dvh] flex-col justify-center px-6 py-24 sm:px-10">
        <div className="absolute inset-x-6 top-6 flex items-center justify-between sm:inset-x-10 sm:top-8 lg:top-8">
          <Image src="/images/appnomics-logo.svg" height={24} width={132} alt="Appnomics" className="h-6" />
          <span className="rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-xs text-foreground/80">Private beta</span>
        </div>

        <div className="mx-auto w-full max-w-[24rem]">
          <h1 className="text-3xl leading-tight">Create your account</h1>
          {error && (
            <div role="alert" data-testid="signup-error" className="mt-5 flex gap-2.5 rounded-xl border border-destructive/25 bg-destructive/[0.06] p-3 text-sm leading-relaxed text-destructive">
              <AlertIcon />
              <p>That access code isn&apos;t valid, or it has already been used. Check it and try again.</p>
            </div>
          )}

          <div className="mt-8 space-y-4">
            {google && (
              <form action={googleAction} className="space-y-4">
                <CodeField prefill={prefill} offer={offer} />
                <Button type="submit" variant="outline" className="h-11 w-full gap-3 border-[#dadce0] bg-white text-[#1f1f1f] hover:bg-[#f8f9fa] hover:text-[#1f1f1f]">
                  <GoogleMark />
                  Continue with Google
                </Button>
              </form>
            )}
            {dev && (
              <form action={devAction} className="space-y-2 border-t border-border pt-4">
                <label htmlFor="email" className="text-sm">
                  Email (development sign-in)
                </label>
                <Input id="email" name="email" type="email" required placeholder="you@example.com" />
                <Input name="code" type="text" autoComplete="off" required defaultValue={prefill} placeholder="Access code" aria-label="Access code" />
                <Button type="submit" variant="outline" className="w-full">
                  Create account
                </Button>
              </form>
            )}
            {!google && !dev && <p className="text-sm text-foreground/80">No sign-in method is configured. Set AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET.</p>}
          </div>

          <div className="mt-6 space-y-2 text-center text-sm text-foreground/72">
            <p>
              Already have an account?{" "}
              <Link href={withArrival("/signin", arrival)} className="text-foreground underline underline-offset-4 hover:no-underline">
                Sign in
              </Link>
            </p>
            <p>
              No code?{" "}
              <a href={REQUEST_ACCESS_HREF} className="text-foreground underline underline-offset-4 hover:no-underline">
                Request access
              </a>
            </p>
          </div>

          <p className="mt-6 text-center text-xs text-foreground/65">Google is only used to sign you in.</p>
        </div>
      </section>

      {/* Just the picture: one of our own builds, running off the right edge. Hidden on phones and tablets. */}
      <aside aria-hidden="true" data-testid="signup-art" className="hidden items-center bg-white lg:flex lg:pl-24">
        <div
          className="h-[min(62vh,40rem)] w-full rounded-l-[32px] bg-cover bg-left-top bg-no-repeat"
          style={{ backgroundImage: "url(/images/joyride-hero.png)" }}
        />
      </aside>
    </main>
  );
}

function CodeField({ prefill, offer }: { prefill: string; offer: string | null }) {
  return (
    <div>
      <label htmlFor="code" className="text-sm font-medium">
        Access code
      </label>
      <Input
        id="code"
        name="code"
        type="text"
        required
        defaultValue={prefill}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        aria-describedby="code-hint"
        placeholder="NAME-XXXX-XXXX-XXXX"
        className="mt-1.5 h-11 uppercase tracking-wide placeholder:normal-case placeholder:tracking-normal"
      />
      <p id="code-hint" data-testid="code-hint" className="mt-1.5 text-xs text-foreground/72">
        {offer ? `Your code gives you ${offer}.` : "Enter the code you were sent."} Added to someone&apos;s team? You need no code: sign in instead.
      </p>
    </div>
  );
}
