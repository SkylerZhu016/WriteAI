import subprocess, sys, os

def build_frontend():
    frontend_dir = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "frontend"))
    if not os.path.isdir(frontend_dir):
        print("Error: frontend/ directory not found")
        sys.exit(1)
    
    dist_dir = os.path.join(frontend_dir, "dist")
    node_modules = os.path.join(frontend_dir, "node_modules")
    
    if not os.path.isdir(node_modules):
        print("Installing frontend dependencies...")
        subprocess.run(["npm", "install"], cwd=frontend_dir, check=True, shell=True)
    
    print("Building frontend...")
    subprocess.run(["npm", "run", "build"], cwd=frontend_dir, check=True, shell=True)
    
    if os.path.isdir(dist_dir):
        print(f"Frontend built successfully: {dist_dir}")
    else:
        print("Error: Build failed - dist/ directory not created")
        sys.exit(1)

if __name__ == "__main__":
    build_frontend()
