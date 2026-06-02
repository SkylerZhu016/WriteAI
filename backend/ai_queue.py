import asyncio
from typing import Callable, Any

class AIQueue:
    def __init__(self, max_concurrent: int = 2):
        self.semaphore = asyncio.Semaphore(max_concurrent)
    
    async def enqueue(self, func: Callable, *args, **kwargs) -> Any:
        async with self.semaphore:
            return await func(*args, **kwargs)

# Singleton
_queue = AIQueue(max_concurrent=2)

def get_ai_queue() -> AIQueue:
    return _queue
