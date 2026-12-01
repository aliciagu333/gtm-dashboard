#!/usr/bin/env python3
"""ConfigChange hook (rail BR-5, D108): project settings, local settings and skills cannot change during a build
session. Alicia changes them outside a Claude Code session, or the planning chat does."""
import sys
sys.exit(2)
