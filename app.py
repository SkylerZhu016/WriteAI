import os, sys, subprocess, webbrowser, socket
import uvicorn
from pathlib import Path

BASE_DIR = Path(__file__).parent
HOST = "127.0.0.1"
PORT = 8550


def is_port_in_use(host, port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex((host, port)) == 0

def main():
    # Step 1: Check/create .env
    env_file = BASE_DIR / ".env"
    env_template = BASE_DIR / ".env.template"
    if not env_file.exists():
        print("\n[1/4] Creating .env from template...")
        subprocess.run(["copy", str(env_template), str(env_file)], shell=True)
        print("      Please edit .env with your API key before using AI features.")
    else:
        print("[1/4] .env found.")
    
    # Step 2: Check/build frontend
    dist_dir = BASE_DIR / "frontend" / "dist"
    if not dist_dir.exists():
        print("[2/4] Frontend not built. Building now...")
        build_script = BASE_DIR / "scripts" / "build_frontend.py"
        result = subprocess.run([sys.executable, str(build_script)], cwd=str(BASE_DIR))
        if result.returncode != 0:
            print("ERROR: Frontend build failed. Check the errors above.")
            sys.exit(1)
        print("      Frontend build complete.")
    else:
        print("[2/4] Frontend dist/ found.")
    
    # Step 3: Start server
    print("[3/4] Starting server...")
    if is_port_in_use(HOST, PORT):
        print(f"ERROR: Port {PORT} is already in use on {HOST}.")
        print("      Another WriteAI server may already be running.")
        print("      Stop the old process or run this command to find it:")
        print(f"      netstat -ano | findstr :{PORT}")
        sys.exit(1)
    print(f"      Server running at http://localhost:{PORT}")
    print(f"      API at http://localhost:{PORT}/api/health")
    
    # Step 4: Open browser
    print("[4/4] Opening browser...")
    webbrowser.open(f"http://localhost:{PORT}")
    
    print("\n" + "="*50)
    print("  WriteAI - Ready!")
    print("  Press Ctrl+C to stop")
    print("="*50 + "\n")
    
    # IMPORTANT: Add backend to Python path
    sys.path.insert(0, str(BASE_DIR))
    
    uvicorn.run(
        "backend.main:app",
        host=HOST,
        port=PORT,
        reload=False
    )

if __name__ == "__main__":
    main()
