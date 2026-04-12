import httpx
import asyncio

async def test():
    async with httpx.AsyncClient() as c:
        try:
            # First, check if server is up
            r = await c.get("http://127.0.0.1:8080/static/index.html")
            print("Server UI HTTP status:", r.status_code)
            
            # Since we cannot easily fake a Bearer token without SSO, we'll try an unauthenticated request
            print("Fetching API without token (should be 401)")
            r2 = await c.get("http://127.0.0.1:8080/api/todos")
            print("API HTTP status:", r2.status_code, r2.text)
        except Exception as e:
            print("Error connecting:", e)

asyncio.run(test())
