export const dynamic = 'force-dynamic'

/** Whether the process answers; it says nothing about any site. */
export async function GET() {
  return new Response(null, { status: 204 })
}
