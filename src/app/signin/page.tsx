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
import { afterSignIn, withArrival, type Arrival } from "@/lib/auth-links";
export const dynamic = "force-dynamic";

/**
 * Sign in, for people who already have an account: the logo in the corner and the ways to sign in, centered, nothing else.
 * New people create their account on /signup with their access code.
 */
export default async function SignIn({ searchParams }: { searchParams: Promise<Arrival & { error?: string }> }) {
  const { idea, kind, pack, error } = await searchParams;
  const arrival: Arrival = { idea, kind, pack };
  const target = afterSignIn(arrival);
  // Decide by whether this person may still use the builder, not by whether a session cookie exists:
  // after a code is revoked or access ends the cookie is still there, and sending them on would loop back here.
  if (await getUser()) redirect(target);

  const google = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const dev = devLoginEnabled();
  const signupHref = withArrival("/signup", arrival);

  async function googleAction() {
    "use server";
    await signIn("google", { redirectTo: target });
  }
  async function devAction(fd: FormData) {
    "use server";
    try {
      await signIn("dev", { email: String(fd.get("email") ?? ""), redirectTo: target });
    } catch (e) {
      if (e instanceof AuthError) redirect(withArrival("/signin", arrival, "AccessDenied"));
      throw e;
    }
  }

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center px-4 py-16">
      <Image src="/images/appnomics-logo.svg" height={24} width={132} alt="Appnomics" className="absolute left-6 top-6 h-6 sm:left-10 sm:top-8" />
      <div className="w-full max-w-[22rem] text-center">
        <h1 className="text-3xl leading-tight">Sign in</h1>
        {error && (
          <div role="alert" data-testid="signin-error" className="mt-5 flex gap-2.5 rounded-xl border border-destructive/25 bg-destructive/[0.06] p-3 text-left text-sm leading-relaxed text-destructive">
            <AlertIcon />
            <p>
              {error === "AccessEnded" ? (
                <>
                  Your free access has ended. To keep building,{" "}
                  <a href={REQUEST_ACCESS_HREF} className="underline underline-offset-4">
                    write to us
                  </a>{" "}
                  or enter a new code on{" "}
                  <Link href={signupHref} className="underline underline-offset-4">
                    Create your account
                  </Link>
                  .
                </>
              ) : (
                <>
                  We couldn&apos;t find an account for that email. New here?{" "}
                  <Link href={signupHref} className="underline underline-offset-4">
                    Create your account
                  </Link>{" "}
                  with the code you were sent.
                </>
              )}
            </p>
          </div>
        )}

        <div className="mt-8 space-y-4">
          {google && (
            <form action={googleAction}>
              <Button type="submit" variant="outline" className="h-11 w-full gap-3 border-[#dadce0] bg-white text-[#1f1f1f] hover:bg-[#f8f9fa] hover:text-[#1f1f1f]">
                <GoogleMark />
                Continue with Google
              </Button>
            </form>
          )}
          {dev && (
            <form action={devAction} className="space-y-2 border-t border-border pt-4 text-left">
              <label htmlFor="email" className="text-sm">
                Email (development sign-in)
              </label>
              <Input id="email" name="email" type="email" required placeholder="you@example.com" />
              <Button type="submit" variant="outline" className="w-full">
                Sign in
              </Button>
            </form>
          )}
          {!google && !dev && <p className="text-sm text-foreground/80">No sign-in method is configured. Set AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET.</p>}
        </div>

        <p className="mt-6 text-sm text-foreground/72">
          New here?{" "}
          <Link href={signupHref} className="text-foreground underline underline-offset-4 hover:no-underline">
            Create your account
          </Link>
        </p>
      </div>
    </main>
  );
}
