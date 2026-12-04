Import("env")

env.Replace(UPLOADER=env.subst("$PROJECT_DIR/tools/espota.py"))
